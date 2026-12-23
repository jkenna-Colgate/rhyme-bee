/**
 * The Retrieval override layer (ADR-0015): the committed file that sets a word's
 * Tier by name, over the prevalence the split is otherwise drawn from. Its rules
 * live here and nowhere else, so the IO, the build and the editor cannot spell
 * the format differently.
 */

import { normaliseWord } from "./cmudict.ts";
import { knownStem } from "./lemmatise.ts";
import { splitCsvRow } from "./pipeline.ts";
import { isRare, type ScoringConfig } from "./scoring.ts";
import { parseTierMoves } from "./tierMoves.ts";
import { tierFor, type Tier } from "./verdict.ts";

/**
 * Three verdicts set a Tier; `none` withdraws one. "Undoing" with `answer-common`
 * instead would pin the word to +3.0 and silently strip a rare word's bonus.
 */
export type TierVerdict = "bonus" | "answer-rare" | "answer-common" | "none";

/** The three verdicts that patch a value. `none` patches nothing, by definition. */
export type PatchingVerdict = Exclude<TierVerdict, "none">;

/** The verdicts in the picker's order; the parser, the write route and the menu all check against this one list. */
export const VERDICTS: readonly TierVerdict[] = ["bonus", "answer-rare", "answer-common", "none"];

/** True when `value` names one of the four verdicts this layer recognises. */
export function isTierVerdict(value: string): value is TierVerdict {
  return (VERDICTS as readonly string[]).includes(value);
}

/** Worded once so a caller can prepend its own context, a CSV line or a request body. */
export function notAVerdict(value: string): string {
  return `"${value}" is not a verdict. Expected one of ${VERDICTS.join(", ")}.`;
}

/**
 * Numbers rather than verdicts, so the tiering path stays single (ADR-0015). The
 * values are not free: `bonus` and `answer-common` sit outside the observed data
 * range, and `answer-rare` sits between the Answer line and `rareKnownnessCutoff`
 * with only a few hundredths either side, so `checkTierSentinels` guards it.
 */
export const VERDICT_VALUE: Record<PatchingVerdict, number> = {
  bonus: -3.0,
  "answer-rare": 1.1,
  "answer-common": 3.0,
};

/**
 * The verdict's sentinel when it patches one, else measured prevalence. The picker
 * and the write route read this rather than copy it, so they cannot drift from
 * the build.
 */
export function overriddenValue(
  verdict: TierVerdict | undefined,
  measured: number | undefined,
): number | undefined {
  if (verdict !== undefined && verdict !== "none") return VERDICT_VALUE[verdict];
  return measured;
}

/** What stands on one word, layer by layer, below its measured prevalence. */
export interface WordLayers {
  /** The editor's standing verdict on the word, if any. */
  verdict?: TierVerdict;
  /** Whether that verdict is locked. */
  locked?: boolean;
  /** Whether `data/tier-moves.csv` moves the word to Answer. */
  moved?: boolean;
}

/**
 * A word's value with every layer applied, lowest to highest: prevalence, the
 * editor's verdicts, the job's moves, a locked editor verdict (ADR-0015 amended).
 * A move over an editor's Answer verdict keeps the editor's rarity; otherwise it
 * keeps a measured value that already makes an Answer and takes the rare-Answer
 * sentinel where it does not: a word players produce and few recognise is still
 * rare by the measure the rare bonus is drawn on. Every reader goes through this,
 * so the screen cannot drift from the next rebuild.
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

/** One line of the file: what was decided about one word, and when. */
export interface TierOverrideRow {
  word: string;
  verdict: TierVerdict;
  /**
   * What prevalence said when the judgement was made, or null with no row. An
   * audit trail, never a training set: overrides never calibrate the threshold.
   */
  measured: number | null;
  /** When the judgement was made (ISO 8601). */
  decided: string;
  /** Whatever the editor wanted to say about it. Free text, may be empty. */
  note: string;
  /**
   * Puts this verdict over the Tier moves Session Records make (ADR-0015 amended).
   * Last row wins, so a later row without it clears the lock.
   */
  locked?: true;
}

/** Column order. `locked` is optional, so a row written without it is an unlocked verdict. */
export const TIER_OVERRIDE_HEADER = "word,verdict,measured,decided,note,locked";

/** What the `locked` column holds on a locked row. */
const LOCKED = "locked";

const COLUMNS = 5;
const COLUMNS_WITH_LOCK = 6;

/** The verdict a value is the sentinel of, or null for a measured prevalence; for readouts. */
export function verdictForValue(value: number): PatchingVerdict | null {
  for (const verdict of Object.keys(VERDICT_VALUE) as PatchingVerdict[]) {
    if (VERDICT_VALUE[verdict] === value) return verdict;
  }
  return null;
}

/**
 * One newline-terminated line, ready to append. The note is flattened to one line:
 * the file is read a line at a time, so a newline the editor typed would make a
 * row the parser cannot read back.
 */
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

/**
 * Every row in file order, not collapsed, so a readout can see a word's several
 * rows. A malformed row throws: dropping it would leave the word at exactly the
 * Tier this file exists to correct.
 */
export function parseTierOverrides(text: string): TierOverrideRow[] {
  const out: TierOverrideRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;

    const fields = splitCsvRow(line);
    // A header, rewritten or not; `verdict` is not a verdict, so no row collides.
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

/** A word's standing verdict, and how many rows it took to get there. */
export interface ResolvedOverride extends TierOverrideRow {
  /** How many rows this word carries. More than one means it was reversed. */
  rows: number;
}

/**
 * One standing verdict per word, last row wins: the file is append-only
 * (ADR-0015), and the row count travels with the verdict so a readout can flag
 * a reversal.
 */
export function resolveTierOverrides(rows: TierOverrideRow[]): Map<string, ResolvedOverride> {
  const resolved = new Map<string, ResolvedOverride>();
  for (const row of rows) {
    const seen = resolved.get(row.word)?.rows ?? 0;
    resolved.set(row.word, { ...row, rows: seen + 1 });
  }
  return resolved;
}

/** What a word's Tier is worked out from, before the next build merges the file. */
export interface StandingTierInput {
  /** The index's own `Derivation.lemmaCandidates`: the walk `RhymeIndex#tier` makes. */
  lemmaCandidates: (word: string) => string[];
  /** The pinned prevalence norms, parsed and unpatched. */
  measured: ReadonlyMap<string, number>;
  /** `data/tier-overrides.csv` as text; empty when no verdict stands. */
  overrides: string;
  /** `data/tier-moves.csv` as text; empty or absent when nothing has moved. */
  moves?: string;
  /** The Answer/Bonus line the built index carries. */
  knownnessThreshold: number;
}

/**
 * Each word's Tier as the next build will make it, for a reader that must see a
 * verdict the moment it is written, as the Candidate Queue must. A word with no
 * value on the lemma walk is a Bonus Word, as in the index.
 */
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

/** Each word's layers, read off the two files. */
export function standingLayers(overrides: string, moves: string): (word: string) => WordLayers {
  return layersFrom(resolveTierOverrides(parseTierOverrides(overrides)), parseTierMoves(moves));
}

/** Each word's layers, from verdicts and moves already parsed, as the Editor's Pass holds them. */
export function layersFrom(
  standing: ReadonlyMap<string, Pick<TierOverrideRow, "verdict" | "locked">>,
  moved: ReadonlySet<string>,
): (word: string) => WordLayers {
  return (word) => {
    const row = standing.get(word);
    return { verdict: row?.verdict, locked: row?.locked === true, moved: moved.has(word) };
  };
}

/** The part of the index build's data this stage touches. Mutated. */
export interface TierOverrideTarget {
  /** The measured prevalence map, patched in place. */
  prevalence: Map<string, number>;
}

/** One word's override as applied, so the build can report what the layer did. */
export interface AppliedTierOverride {
  word: string;
  verdict: TierVerdict;
  /** The value written, or null for a `none`, which withdraws rather than sets. */
  patched: number | null;
  /** How many rows the word carries; more than one is a reversal. */
  rows: number;
  /** Whether the prevalence data held the word before the patch. */
  hadPrevalence: boolean;
}

/**
 * Merge the layer over the parsed prevalence map before any Tier is read, so no
 * adjudication code learns overrides exist. Global across a word's Rhyme Keys
 * (ADR-0015). A `none` neither writes nor removes a value: prevalence governs.
 */
export function applyTierOverrides(
  text: string,
  target: TierOverrideTarget,
): AppliedTierOverride[] {
  return applyTierLayers({ overrides: text, moves: "" }, target).overridden;
}

/** One move as the build applied it, so the build can report what the moves did. */
export interface AppliedTierMove {
  word: string;
  /** The value the word now carries; for a locked word, the editor's. */
  patched: number | null;
  /** The unlocked editor verdict the move beat, if it beat one. */
  overrode: TierVerdict | null;
  /** Whether a locked editor verdict held the word where the editor put it. */
  locked: boolean;
}

/**
 * Merge both layers over the parsed prevalence map, by `layeredValue`. `overridden`
 * reports the editor's rows and `moved` what the moves did over them.
 */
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

// --- the build-time guard ------------------------------------------------------

/** The two knobs a sentinel's meaning hangs on. */
export interface TierKnobs {
  /** The Answer/Bonus line: a word tiers to Answer when its value clears this. */
  knownnessThreshold: number;
  /** The scoring configuration, which owns the rare line. */
  scoring: ScoringConfig;
}

/** One sentinel that no longer means what it was chosen to mean. */
export interface SentinelFault {
  verdict: PatchingVerdict;
  /** The value that verdict compiles to. */
  value: number;
  /** What it was chosen to produce, in words. */
  expected: string;
  /** What it produces now. */
  actual: string;
  /** Which knob moved out from under it. */
  knob: "knownnessThreshold" | "rareKnownnessCutoff";
}

/**
 * The sentinels' guard: a moved knob would silently re-tier every word the editor
 * judged, so the build fails on a non-empty result. It asks `tierFor` and `isRare`
 * rather than restating them, so a changed comparison cannot hide behind a stale copy.
 */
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

/** What a sentinel produces: which Tier, and (for an Answer) whether it is rare. */
interface Outcome {
  tier: Tier;
  rare: boolean;
}

/** What each verdict was chosen to produce. Rarity is read only for an Answer: Bonus Words score nothing. */
const INTENDED: Record<PatchingVerdict, Outcome> = {
  bonus: { tier: "bonus", rare: false },
  "answer-rare": { tier: "answer", rare: true },
  "answer-common": { tier: "answer", rare: false },
};

function describe(outcome: Outcome): string {
  if (outcome.tier === "bonus") return "a Bonus Word";
  return outcome.rare ? "an Answer, and rare" : "an ordinary Answer";
}

/** Quote a field only when it needs it, so the file stays readable in a diff. */
function csvField(value: string): string {
  if (!/[",\r\n]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}
