/**
 * Correcting a word the engine already reads wrongly. `proposeCorrection` asks
 * an agent and writes nothing, so declining a proposal costs nothing (ADR-0017).
 * `applyCorrection` writes `data/supplement.dict`, rebuilds the index and
 * rechecks the days on the word's Rhyme Keys before and after, which covers both
 * a join (adds a key) and a replace (moves it).
 *
 * Replace and join are two contents for the existing merge: a join writes the
 * engine's readings and the new one as alternates (ADR-0017). It carries over
 * the readings the editor was shown, post-Normalisation, so the editor approves
 * what is written.
 *
 * Hazard: a join copies any reading an appending Normalisation made into the
 * supplement, where it survives the rule being re-measured or withdrawn
 * (ADR-0010). One word wide, and only where the editor chose join.
 */

import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normaliseWord } from "../src/cmudict.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../src/phonology.ts";
import { respell } from "../src/respelling.ts";
import { nextDateOf, type PuzzleFacts, type Schedule, type ScheduleDay } from "../src/schedule.ts";
import { seedWordChecksAfterWrite } from "../src/seedWord.ts";
import { gatherEvidence, type EvidenceContext } from "../src/supplementEvidence.ts";
import type { RhymeIndex } from "../src/rhymeIndex.ts";
import type { RebuildResult } from "../web/src/editor/add.ts";
import type {
  CorrectionMode,
  CorrectionOutcome,
  CorrectionWriteResult,
  DayMovement,
} from "../web/src/editor/correction.ts";
import { authorWithAgent, type AgentAuthor } from "./editorAdd.ts";
import { readScheduledDay, type DayReadout } from "./editorDay.ts";
import { root } from "./editorShell.ts";

/**
 * Ask an agent for a corrected reading, and write nothing. Judged with the same
 * `gatherEvidence` call as the queue's `needs-correction`, so the two cannot
 * disagree. A word with no reading, or one already on the target, is
 * `nothing-to-correct` without asking the agent.
 */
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

/** One approved correction, as the caller names it. */
export interface CorrectionAsk {
  word: string;
  /** The Rhyme Key the Candidate was aimed at. Carried through for the readout. */
  target: RhymeKey;
  /** The agent's proposal, echoed back. */
  phonemes: Pronunciation;
  mode: CorrectionMode;
  /** For a replace, readings the editor kept to stand with `phonemes`, written before it. */
  kept?: readonly Pronunciation[];
}

/**
 * `context` is read before the write: the word's old readings are half the
 * recheck's union and all of what a join carries over. `openIndex` is a function
 * because it is called on both sides of the rebuild.
 */
export interface CorrectionDeps {
  context: () => EvidenceContext;
  schedule: () => Schedule;
  /** The editor's calendar date, from which each rechecked day's next date is found. */
  today: () => string;
  openIndex: () => RhymeIndex;
  rebuild: () => Promise<RebuildResult>;
  /** Where the reading lands. `data/supplement.dict`, live. */
  supplementPath?: string;
  /** Where the editor approved it, which the supplement's comment names. The Editor's Pass unless said. */
  source?: CorrectionSource;
}

/**
 * Where an editor approved a correction: the Editor's Pass, on an agent's
 * proposal; a Batch's No False Accepts ruling list; or that list's rhymes the
 * Judge left undecided.
 */
export type CorrectionSource = "editors-pass" | "batch" | "batch-undecided";

const APPROVED_IN: Record<CorrectionSource, string> = {
  "editors-pass": "in the Editor's Pass",
  batch: "on a Batch's No False Accepts ruling list (#268)",
  "batch-undecided": "on a Batch's ruling list, confirming a rhyme the Judge left undecided (#293)",
};

/**
 * Approve a correction: read the days, write, rebuild, read the days again. Any
 * other order reports no movement. The recheck runs even if the rebuild failed:
 * the old artifact then reads as unmoved, which is true, and `rebuilt` says why.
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

  appendPlanned(planned, ask.target, deps);
  const rebuilt = await deps.rebuild();
  const after = days.map((day) => readDay(deps.openIndex, schedule, day.date));

  return {
    ...planned,
    rechecked,
    rebuilt,
    days: days.map((day, i) => movementOf(word, day, before[i]!, after[i]!)),
      // A reading given to a scheduled Seed Word is one of the times the Seed Word test runs.
    seedWords: seedWordChecksAfterWrite(schedule.days, [word], rebuilt.ok, deps.openIndex),
  };
}

/** What one correction wrote: the word, the readings in file order, and the Rhyme Keys on either side. */
export type CorrectionWritten = Pick<CorrectionWriteResult, "word" | "mode" | "written" | "keysBefore" | "keysAfter">;

/**
 * Write a correction with no rebuild and no day read: a Batch's ruling list
 * rebuilds once at the end, so the index is stale until then. `context` must
 * read the supplement from disk on every call, so a word joined twice in one
 * sitting joins the reading the first write gave it.
 */
export function writeCorrection(
  ask: CorrectionAsk,
  deps: Pick<CorrectionDeps, "context" | "supplementPath" | "source">,
): CorrectionWritten {
  const planned = planCorrection(ask, deps.context());
  appendPlanned(planned, ask.target, deps);
  return planned;
}

/** What a correction will write, worked out from the readings the word holds before it. */
function planCorrection(ask: CorrectionAsk, ctx: EvidenceContext): CorrectionWritten {
  const word = normaliseWord(ask.word);
  const current = ctx.pronunciations.get(word) ?? [];
  const written = readingsToWrite(current, ask.phonemes, ask.mode, ask.kept);
  return { word, mode: ask.mode, written, keysBefore: keysOf(current), keysAfter: keysOf(written) };
}

/** Append a planned correction to the supplement, with the Rhyme Key it was aimed at and where it was approved. */
function appendPlanned(
  planned: CorrectionWritten,
  target: RhymeKey,
  deps: Pick<CorrectionDeps, "supplementPath" | "source">,
): void {
  appendCorrection(
    deps.supplementPath ?? resolve(root, "data", SUPPLEMENT),
    { word: planned.word, mode: planned.mode, target, readings: planned.written, source: deps.source },
  );
}

/**
 * The readings one correction writes, in file order. Replace is the proposal
 * alone, or the editor's kept readings then the proposal. Join is every reading
 * the engine holds then the proposal, which the parser merges into one set. A
 * proposal the engine already holds is not written twice.
 */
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

/** Every Rhyme Key a set of readings computes to, deduplicated, unstressed dropped. */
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

/**
 * The scheduled days the given Rhyme Keys reach, each under the next date it
 * plays on or after `today`: a past first-lap date is a day nobody will play.
 * Usually none, since most Candidates aim at a key the schedule never dealt.
 */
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

/**
 * `null` for a day that would not read: the reading is already written, so this
 * is reported rather than thrown past the write.
 */
function readDay(openIndex: () => RhymeIndex, schedule: Schedule, date: string): DayReadout | null {
  try {
    return readScheduledDay(openIndex, schedule, date);
  } catch {
    return null;
  }
}

/**
 * `moved` is true when a figure changed or the word entered or left the day's
 * lists; a Bonus Word arriving moves no figure. The day is named from the
 * schedule, so a day the index could not build is still named.
 */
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

const SUPPLEMENT = "supplement.dict";

/** Its own section, apart from the adds': an add fills a gap, and a correction overrides what the sources assert. */
const CORRECTION_SECTION =
  "# --- Corrections the editor approved against the engine's own reading, in the\n" +
  "# Editor's Pass or on a Batch's ruling list; each comment says which (ADR-0009, ADR-0017). ---";

interface CorrectionEntry {
  word: string;
  mode: CorrectionMode;
  target: RhymeKey;
  readings: Pronunciation[];
  /** The Editor's Pass when absent. */
  source?: CorrectionSource;
}

/**
 * A comment line, then the reading or, for a join, alternate-pronunciation
 * entries. The comment is a whole line because the parser strips only lines
 * starting with `#`; it says replace or join, which the lines cannot.
 *
 * A last line missing its newline is repaired first: a fused line would make the
 * head word `supplement.dictword` and the entry would vanish silently.
 */
function appendCorrection(path: string, entry: CorrectionEntry): void {
  const existing = readFileSync(path, "utf8");
  const opener = existing === "" || existing.endsWith("\n") ? "" : "\n";
  const section = existing.includes(CORRECTION_SECTION) ? "" : `\n${CORRECTION_SECTION}\n`;
  appendFileSync(path, `${opener}${section}${correctionLines(entry)}\n`);
}

/** The comment and the entries for one correction, as text. */
export function correctionLines({ word, mode, target, readings, source = "editors-pass" }: CorrectionEntry): string {
  const approved = `# ${word}: correction approved ${APPROVED_IN[source]}, against ${target}`;
  const note =
    mode === "join"
      ? `${approved} — joins the engine's reading as an alternate rather than replacing it, so ` +
        `the word is accepted on either pronunciation (ADR-0017).`
      : `${approved} — replaces every reading the pinned sources hold for this word (ADR-0009).`;
  const entries = readings.map(
    (phonemes, i) => `${word}${i === 0 ? "" : `(${i + 1})`} ${phonemes.join(" ")}`,
  );
  return [note, ...entries].join("\n");
}
