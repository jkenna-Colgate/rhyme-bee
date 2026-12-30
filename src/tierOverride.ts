import { normaliseWord } from "./cmudict.ts";
import { knownStem } from "./lemmatise.ts";
import { csvField, splitCsvRow } from "./pipeline.ts";
import { isRare, type ScoringConfig } from "./scoring.ts";
import { parseTierMoves } from "./tierMoves.ts";
import { tierFor, type Tier } from "./verdict.ts";

/**
 * `none` withdraws a verdict. "Undoing" with `answer-common` instead would pin the word to +3.0 and
 * silently strip a rare word's bonus.
 */
export type TierVerdict = "bonus" | "answer-rare" | "answer-common" | "none";

export type PatchingVerdict = Exclude<TierVerdict, "none">;

/** In the picker's order. */
export const VERDICTS: readonly TierVerdict[] = ["bonus", "answer-rare", "answer-common", "none"];

export function isTierVerdict(value: string): value is TierVerdict {
  return (VERDICTS as readonly string[]).includes(value);
}

export function notAVerdict(value: string): string {
  return `"${value}" is not a verdict. Expected one of ${VERDICTS.join(", ")}.`;
}

/**
 * `bonus` and `answer-common` sit outside the observed data range. `answer-rare` sits between the
 * Answer line and `rareKnownnessCutoff`, so `checkTierSentinels` guards it (ADR-0015).
 */
export const VERDICT_VALUE: Record<PatchingVerdict, number> = {
  bonus: -3.0,
  "answer-rare": 1.1,
  "answer-common": 3.0,
};

export function overriddenValue(
  verdict: TierVerdict | undefined,
  measured: number | undefined,
): number | undefined {
  if (verdict !== undefined && verdict !== "none") return VERDICT_VALUE[verdict];
  return measured;
}

export interface WordLayers {
  verdict?: TierVerdict;
  locked?: boolean;
  /** Whether `data/tier-moves.csv` moves the word to Answer. */
  moved?: boolean;
}

/**
 * Lowest to highest: prevalence, the editor's verdicts, the job's moves, a locked editor verdict
 * (ADR-0015, amended 2026-10-25). A moved word that measures below the Answer line takes the
 * rare-Answer sentinel: a word players produce and few recognise is still rare by the measure the
 * rare bonus is drawn on.
 */
export function layeredValue(
  layers: WordLayers,
  measured: number | undefined,
): number | undefined {
  const { verdict, locked = false, moved = false } = layers;
  if (!moved || (locked && verdict !== undefined)) return overriddenValue(verdict, measured);
  if (verdict === "answer-rare" || verdict === "answer-common") return VERDICT_VALUE[verdict];
  return Math.max(measured ?? -Infinity, VERDICT_VALUE["answer-rare"]);
}

export interface TierOverrideRow {
  word: string;
  verdict: TierVerdict;
  /**
   * What prevalence said when the judgement was made, or null with no row. An audit trail, never a
   * training set: overrides never calibrate the threshold (ADR-0015).
   */
  measured: number | null;
  decided: string;
  note: string;
  /** Last row wins, so a later row without it clears the lock. */
  locked?: true;
}

/** `locked` is optional, so a row written without it is an unlocked verdict. */
export const TIER_OVERRIDE_HEADER = "word,verdict,measured,decided,note,locked";

const LOCKED = "locked";

const COLUMNS = 5;
const COLUMNS_WITH_LOCK = 6;

export function verdictForValue(value: number): PatchingVerdict | null {
  for (const verdict of Object.keys(VERDICT_VALUE) as PatchingVerdict[]) {
    if (VERDICT_VALUE[verdict] === value) return verdict;
  }
  return null;
}

/** The note is flattened, since a newline the editor typed would make a row the parser cannot read back. */
export function serialiseTierOverride(row: TierOverrideRow): string {
  const fields = [
    row.word,
    row.verdict,
    row.measured === null ? "" : String(row.measured),
    row.decided,
    row.note.replace(/\r?\n/g, " "),
  ];
  if (row.locked === true) fields.push(LOCKED);
  return fields.map(csvField).join(",") + "\n";
}

/** A malformed row throws: dropping it would leave the word at exactly the Tier this file exists to correct. */
export function parseTierOverrides(text: string): TierOverrideRow[] {
  const out: TierOverrideRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;

    const fields = splitCsvRow(line);
    // `verdict` is not a verdict, so no row collides with a header.
    if (fields[0]?.trim() === "word" && fields[1]?.trim() === "verdict") continue;

    if (fields.length !== COLUMNS && fields.length !== COLUMNS_WITH_LOCK) {
      throw new Error(
        `Tier override "${line}": expected ${COLUMNS} or ${COLUMNS_WITH_LOCK} columns ` +
          `(${TIER_OVERRIDE_HEADER}), found ${fields.length}.`,
      );
    }

    const lock = fields[5]?.trim() ?? "";
    if (lock !== "" && lock !== LOCKED) {
      throw new Error(
        `Tier override "${line}": the last column is "${lock}". It is "${LOCKED}" or empty.`,
      );
    }

    const verdict = fields[1]!.trim();
    if (!isTierVerdict(verdict)) {
      throw new Error(`Tier override "${line}": ${notAVerdict(verdict)}`);
    }

    const rawMeasured = fields[2]!.trim();
    const measured = rawMeasured === "" ? null : Number(rawMeasured);
    if (measured !== null && Number.isNaN(measured)) {
      throw new Error(
        `Tier override "${line}": measured is "${rawMeasured}", which is neither a prevalence ` +
          `nor empty. Empty means the word had no prevalence row, which is a different fact.`,
      );
    }

    out.push({
      word: normaliseWord(fields[0]!),
      verdict,
      measured,
      decided: fields[3]!.trim(),
      note: fields[4]!,
      ...(lock === LOCKED ? { locked: true as const } : {}),
    });
  }
  return out;
}

export interface ResolvedOverride extends TierOverrideRow {
  /** More than one means the verdict was reversed. */
  rows: number;
}

/** Last row wins: the file is append-only (ADR-0015). */
export function resolveTierOverrides(rows: TierOverrideRow[]): Map<string, ResolvedOverride> {
  const resolved = new Map<string, ResolvedOverride>();
  for (const row of rows) {
    const seen = resolved.get(row.word)?.rows ?? 0;
    resolved.set(row.word, { ...row, rows: seen + 1 });
  }
  return resolved;
}

export interface StandingTierInput {
  /** The index's own `Derivation.lemmaCandidates`: the walk `RhymeIndex#tier` makes. */
  lemmaCandidates: (word: string) => string[];
  /** The prevalence norms with no override patched in. */
  measured: ReadonlyMap<string, number>;
  overrides: string;
  moves?: string;
  knownnessThreshold: number;
}

/** The Tier the next build will give, for a reader that must see a verdict the moment it is written. */
export function standingTierOf(input: StandingTierInput): (word: string) => Tier {
  const layersOf = standingLayers(input.overrides, input.moves ?? "");
  return (word) => {
    const known = knownStem(
      input.lemmaCandidates(normaliseWord(word)),
      (candidate) => layeredValue(layersOf(candidate), input.measured.get(candidate)),
    );
    return known === null ? "bonus" : tierFor(known.value, input.knownnessThreshold);
  };
}

export function standingLayers(overrides: string, moves: string): (word: string) => WordLayers {
  return layersFrom(resolveTierOverrides(parseTierOverrides(overrides)), parseTierMoves(moves));
}

export function layersFrom(
  standing: ReadonlyMap<string, Pick<TierOverrideRow, "verdict" | "locked">>,
  moved: ReadonlySet<string>,
): (word: string) => WordLayers {
  return (word) => {
    const row = standing.get(word);
    return { verdict: row?.verdict, locked: row?.locked === true, moved: moved.has(word) };
  };
}

export interface TierOverrideTarget {
  prevalence: Map<string, number>;
}

export interface AppliedTierOverride {
  word: string;
  verdict: TierVerdict;
  patched: number | null;
  rows: number;
  hadPrevalence: boolean;
}

/** Runs before any Tier is read, so no adjudication code learns overrides exist (ADR-0015). */
export function applyTierOverrides(
  text: string,
  target: TierOverrideTarget,
): AppliedTierOverride[] {
  return applyTierLayers({ overrides: text, moves: "" }, target).overridden;
}

export interface AppliedTierMove {
  word: string;
  patched: number | null;
  overrode: TierVerdict | null;
  locked: boolean;
}

export function applyTierLayers(
  texts: { overrides: string; moves: string },
  target: TierOverrideTarget,
): { overridden: AppliedTierOverride[]; moved: AppliedTierMove[] } {
  const standing = resolveTierOverrides(parseTierOverrides(texts.overrides));
  const movedWords = parseTierMoves(texts.moves);
  const measured = new Map<string, number | undefined>();
  for (const word of [...standing.keys(), ...movedWords]) {
    measured.set(word, target.prevalence.get(word));
  }

  const overridden: AppliedTierOverride[] = [];
  for (const [word, override] of standing) {
    const hadPrevalence = measured.get(word) !== undefined;
    const patched = override.verdict === "none" ? null : VERDICT_VALUE[override.verdict];
    if (patched !== null) target.prevalence.set(word, patched);
    overridden.push({ word, verdict: override.verdict, patched, rows: override.rows, hadPrevalence });
  }

  const layersOf = layersFrom(standing, movedWords);
  const moved: AppliedTierMove[] = [];
  for (const word of movedWords) {
    const layers = layersOf(word);
    const locked = layers.locked === true;
    const patched = layeredValue(layers, measured.get(word)) ?? null;
    if (patched !== null) target.prevalence.set(word, patched);
    const overrode = !locked && layers.verdict === "bonus" ? layers.verdict : null;
    moved.push({ word, patched, overrode, locked });
  }
  return { overridden, moved };
}

export interface TierKnobs {
  knownnessThreshold: number;
  scoring: ScoringConfig;
}

export interface SentinelFault {
  verdict: PatchingVerdict;
  value: number;
  expected: string;
  actual: string;
  knob: "knownnessThreshold" | "rareKnownnessCutoff";
}

/** The build fails on a non-empty result: a moved line would silently re-tier every word the editor judged. */
export function checkTierSentinels(knobs: TierKnobs): SentinelFault[] {
  const faults: SentinelFault[] = [];
  for (const verdict of Object.keys(VERDICT_VALUE) as PatchingVerdict[]) {
    const value = VERDICT_VALUE[verdict];
    const intended = INTENDED[verdict];
    const actual: Outcome = {
      tier: tierFor(value, knobs.knownnessThreshold),
      rare: isRare(value, knobs.scoring),
    };
    if (describe(intended) === describe(actual)) continue;
    faults.push({
      verdict,
      value,
      expected: describe(intended),
      actual: describe(actual),
      knob: intended.tier === actual.tier ? "rareKnownnessCutoff" : "knownnessThreshold",
    });
  }
  return faults;
}

interface Outcome {
  tier: Tier;
  rare: boolean;
}

/** Rarity is read only for an Answer: Bonus Words score nothing. */
const INTENDED: Record<PatchingVerdict, Outcome> = {
  bonus: { tier: "bonus", rare: false },
  "answer-rare": { tier: "answer", rare: true },
  "answer-common": { tier: "answer", rare: false },
};

function describe(outcome: Outcome): string {
  if (outcome.tier === "bonus") return "a Bonus Word";
  return outcome.rare ? "an Answer, and rare" : "an ordinary Answer";
}
