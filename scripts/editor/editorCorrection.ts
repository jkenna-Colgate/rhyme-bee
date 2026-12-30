/**
 * Hazard: a join carries over the readings the editor was shown, post-Normalisation, so that the editor approves
 * what is written. That copies any reading an appending rule made into the supplement, where it survives the rule
 * being re-measured or withdrawn (ADR-0010).
 */

import { normaliseWord } from "../../src/cmudict.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../../src/phonology.ts";
import { respell } from "../../src/respelling.ts";
import { nextDateOf, type PuzzleFacts, type Schedule, type ScheduleDay } from "../../src/schedule.ts";
import { seedWordChecksAfterWrite } from "../../src/seedWord.ts";
import { gatherEvidence, type EvidenceContext } from "../../src/supplementEvidence.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import type {
  CorrectionMode,
  CorrectionOutcome,
  CorrectionWriteResult,
  DayMovement,
} from "./correctionOutcome.ts";
import { authorWithAgent, type AgentAuthor } from "./editorAdd.ts";
import { readScheduledDay, type DayReadout } from "./editorDay.ts";
import type { RebuildResult } from "./rebuildResult.ts";
import type { DataFiles } from "../shared/dataFiles.ts";

export async function proposeCorrection(
  word: string,
  target: RhymeKey,
  ctx: EvidenceContext,
  authorReading: AgentAuthor = authorWithAgent,
): Promise<CorrectionOutcome> {
  const evidence = gatherEvidence(word, target, ctx);
  const identity = { word: evidence.word, target, current: evidence.direct };

  if (evidence.direct.length === 0 || evidence.rhymesDirectly) {
    return {
      ...identity,
      outcome: "nothing-to-correct",
      rhymesDirectly: evidence.rhymesDirectly,
    };
  }

  const authored = await authorReading(evidence);
  if (authored === null) return { ...identity, outcome: "agent-unavailable" };

  return {
    ...identity,
    outcome: "proposed",
    phonemes: authored,
    key: rhymeKeyOf(authored),
    respelling: respell(authored),
    // Reported, not enforced: a proposal that misses the target is the word's
    // honest reading, and approving it turns "not a word we know" into "not on our rhyme list".
    reaches: rhymeKeyOf(authored) === target,
  };
}

export interface CorrectionAsk {
  word: string;
  phonemes: Pronunciation;
  mode: CorrectionMode;
  /** For a replace, readings the editor kept to stand with `phonemes`, written before it. */
  kept?: readonly Pronunciation[];
}

export interface CorrectionDeps {
  data: DataFiles;
  context: () => EvidenceContext;
  schedule: () => Schedule;
  today: () => string;
  openIndex: () => RhymeIndex;
  rebuild: () => Promise<RebuildResult>;
  source?: CorrectionSource;
}

export type CorrectionSource = "editors-pass" | "batch" | "batch-undecided";

const APPROVED_IN: Record<CorrectionSource, string> = {
  "editors-pass": "Editor's Pass correction (#180)",
  batch: "Batch ruling (#268)",
  "batch-undecided": "Batch ruling, a rhyme the Judge left undecided (#293)",
};

/**
 * In this order, or it reports no movement. The recheck runs even if the rebuild failed: the old artifact then
 * reads as unmoved, which is true, and `rebuilt` says why.
 */
export async function applyCorrection(
  ask: CorrectionAsk,
  deps: CorrectionDeps,
): Promise<CorrectionWriteResult> {
  const planned = planCorrection(ask, deps.context());
  const { word } = planned;
  const schedule = deps.schedule();
  const rechecked = union(planned.keysBefore, planned.keysAfter);

  const days = daysOnKeys(schedule, rechecked, deps.today());
  const before = days.map((day) => readDay(deps.openIndex, schedule, day.date));

  appendPlanned(planned, deps);
  const rebuilt = await deps.rebuild();
  const after = days.map((day) => readDay(deps.openIndex, schedule, day.date));

  return {
    ...planned,
    rechecked,
    rebuilt,
    days: days.map((day, i) => movementOf(word, day, before[i]!, after[i]!)),
    seedWords: seedWordChecksAfterWrite(schedule.days, [word], rebuilt.ok, deps.openIndex),
  };
}

export type CorrectionWritten = Pick<CorrectionWriteResult, "word" | "mode" | "written" | "keysBefore" | "keysAfter">;

/**
 * No rebuild, so the index is stale until the caller rebuilds it. `context` must read the supplement from disk on
 * every call, so a word joined twice in one sitting joins the reading the first write gave it.
 */
export function writeCorrection(
  ask: CorrectionAsk,
  deps: Pick<CorrectionDeps, "data" | "context" | "today" | "source">,
): CorrectionWritten {
  const planned = planCorrection(ask, deps.context());
  appendPlanned(planned, deps);
  return planned;
}

function planCorrection(ask: CorrectionAsk, ctx: EvidenceContext): CorrectionWritten {
  const word = normaliseWord(ask.word);
  const current = ctx.pronunciations.get(word) ?? [];
  const written = readingsToWrite(current, ask.phonemes, ask.mode, ask.kept);
  return { word, mode: ask.mode, written, keysBefore: keysOf(current), keysAfter: keysOf(written) };
}

function appendPlanned(
  { word, written }: CorrectionWritten,
  { data, today, source = "editors-pass" }: Pick<CorrectionDeps, "data" | "today" | "source">,
): void {
  data.supplement.append([{ word, readings: written, date: today(), by: "maintainer", note: APPROVED_IN[source] }]);
}

export function readingsToWrite(
  current: readonly Pronunciation[],
  proposed: Pronunciation,
  mode: CorrectionMode,
  kept: readonly Pronunciation[] = [],
): Pronunciation[] {
  const seen = new Set<string>();
  const out: Pronunciation[] = [];
  for (const reading of mode === "replace" ? [...kept, proposed] : [...current, proposed]) {
    const spelling = reading.join(" ");
    if (seen.has(spelling)) continue;
    seen.add(spelling);
    out.push(reading);
  }
  return out;
}

function keysOf(readings: readonly Pronunciation[]): RhymeKey[] {
  const keys: RhymeKey[] = [];
  for (const reading of readings) {
    const key = rhymeKeyOf(reading);
    if (key !== null && !keys.includes(key)) keys.push(key);
  }
  return keys;
}

function union(a: readonly RhymeKey[], b: readonly RhymeKey[]): RhymeKey[] {
  return [...a, ...b.filter((key) => !a.includes(key))];
}

/** Dated by the next time each day plays: a past first-lap date is a day nobody will play. */
export function daysOnKeys(
  schedule: Schedule,
  keys: readonly RhymeKey[],
  today: string,
): ScheduleDay[] {
  const days: ScheduleDay[] = [];
  for (const day of schedule.days) {
    if (!keys.includes(day.rhymeKey)) continue;
    const date = nextDateOf(schedule, day, today);
    if (date !== null) days.push({ ...day, date });
  }
  return days;
}

/** Null for a day that would not read, because by the second read the correction is already written. */
function readDay(openIndex: () => RhymeIndex, schedule: Schedule, date: string): DayReadout | null {
  try {
    return readScheduledDay(openIndex, schedule, date);
  } catch {
    return null;
  }
}

/** A Bonus Word arriving moves no figure, so the day's lists are compared too. */
export function movementOf(
  word: string,
  day: Pick<ScheduleDay, "date" | "seed" | "rhymeKey">,
  before: DayReadout | null,
  after: DayReadout | null,
): DayMovement {
  const heldBefore = holds(before, word);
  const heldAfter = holds(after, word);
  const factsBefore = factsOf(before);
  const factsAfter = factsOf(after);
  return {
    date: day.date,
    seed: day.seed,
    rhymeKey: day.rhymeKey,
    before: factsBefore,
    after: factsAfter,
    heldBefore,
    heldAfter,
    moved: heldBefore !== heldAfter || !sameFacts(factsBefore, factsAfter),
  };
}

function factsOf(readout: DayReadout | null): PuzzleFacts | null {
  return readout !== null && readout.outcome === "day" ? readout.facts : null;
}

function holds(readout: DayReadout | null, word: string): boolean {
  if (readout === null || readout.outcome !== "day") return false;
  return (
    readout.answers.some((w) => w.word === word) ||
    readout.bonusWords.some((w) => w.word === word)
  );
}

function sameFacts(a: PuzzleFacts | null, b: PuzzleFacts | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.answerCount === b.answerCount && a.maxScore === b.maxScore && a.difficulty === b.difficulty
  );
}
