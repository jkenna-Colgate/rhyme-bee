/**
 * One scheduled day of the Editor's Pass as a value, which `editorRead.ts` prints
 * and the web view draws, so the two cannot disagree. The index arrives unopened,
 * as a function, so a mistyped date is answered without loading the artifact.
 * Every failure is a case in the value, never a process exit: an unpinnable Seed
 * reaches players as a silent Free Play, and the diagnosis is the point.
 */

import type { RhymeKey } from "../src/phonology.ts";
import type { PuzzleEntry, RhymeIndex } from "../src/rhymeIndex.ts";
import type { Scorable } from "../src/scoring.ts";
import { measureAnswers } from "../src/curation.ts";
import {
  checkDayDrift,
  scheduleBands,
  scheduledDayFor,
  type DayDrift,
  type PuzzleFacts,
  type Schedule,
  type ScheduleDay,
  type Weekday,
} from "../src/schedule.ts";
import { message } from "./editorShell.ts";

/**
 * Extends `Scorable` so a client re-measuring a rearranged day lands on the
 * engine's own arithmetic. Not a `PuzzleEntry`: the pronunciation and respelling
 * would bloat a payload re-read on every Submit.
 */
export interface DayWord extends Scorable {
  word: string;
}

/**
 * A day the index could build. Its identity is repeated on `drift`, which is the
 * tested core's type, for the sake of a flat payload.
 */
export interface ScheduledDayReadout {
  outcome: "day";
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  weekday: Weekday;
  /** 1-based, for reading the schedule rather than for any behaviour. */
  week: number;
  seed: string;
  /** Plain-English respelling of the Seed, read in its pinned Rhyme Key. */
  seedRespelling: string;
  rhymeKey: RhymeKey;
  /** The three figures as the built index reads the day *now*. */
  facts: PuzzleFacts;
  /** The bands the day was dealt from, the recorded figures, and the verdict. */
  drift: DayDrift;
  answers: DayWord[];
  bonusWords: DayWord[];
}

/**
 * A date the schedule does not cover. It names the date the Schedule begins
 * rather than returning nothing, so a typo reads as a typo instead of as an
 * empty screen. The Schedule loops, so there is no last date to name.
 */
export interface UnscheduledDateReadout {
  outcome: "not-scheduled";
  date: string;
  firstDate: string;
}

/**
 * A scheduled Seed the index cannot pin to the recorded key. Nothing else checks
 * this, and in production it is silent: the player gets Free Play. Names both
 * sides, because the repair chooses between them; an empty `indexRhymeKeys`
 * means the index has no reading for that spelling.
 */
export interface UnpinnableDayReadout {
  outcome: "unpinnable";
  date: string;
  weekday: Weekday;
  week: number;
  seed: string;
  scheduledRhymeKey: RhymeKey;
  /** Every Rhyme Key the built index holds for the Seed. Possibly empty. */
  indexRhymeKeys: RhymeKey[];
  /** What the index said when asked, kept verbatim for the reader. */
  detail: string;
}

export type DayReadout = ScheduledDayReadout | UnscheduledDateReadout | UnpinnableDayReadout;

/** `openIndex` is called at most once, and not at all for a date off the run. */
export function readScheduledDay(
  openIndex: () => RhymeIndex,
  schedule: Schedule,
  date: string,
): DayReadout {
  const listed = scheduledDayFor(schedule, date);
  if (listed === null) {
    return { outcome: "not-scheduled", date, firstDate: schedule.days[0]!.date };
  }
  // A date past the first lap reads as the day it repeats, under its own date:
  // corrections attach to words, not dates.
  const day: ScheduleDay = { ...listed, date };

  const index = openIndex();
  let puzzle: ReturnType<RhymeIndex["buildPuzzle"]>;
  try {
    puzzle = index.buildPuzzle(index.pinSeed(day.seed, day.rhymeKey));
  } catch (error) {
    return unpinnable(index, day, error);
  }

  // Measured over the listed words, so the figures shown and those a client
  // recomputes come from one list.
  const answers = puzzle.answers.map(toDayWord);
  const facts = measureAnswers(answers);

  return {
    outcome: "day",
    date: day.date,
    weekday: day.weekday,
    week: day.week,
    seed: day.seed,
    seedRespelling: puzzle.seedRespelling,
    rhymeKey: day.rhymeKey,
    facts,
    drift: checkDayDrift(day, facts, scheduleBands(schedule)),
    answers,
    bonusWords: puzzle.bonusWords.map(toDayWord),
  };
}

/** Drops `pronunciation` and `respelling` here and nowhere else. */
function toDayWord(entry: PuzzleEntry): DayWord {
  return { word: entry.word, length: entry.length, knownness: entry.knownness };
}

function unpinnable(index: RhymeIndex, day: ScheduleDay, error: unknown): UnpinnableDayReadout {
  return {
    outcome: "unpinnable",
    date: day.date,
    weekday: day.weekday,
    week: day.week,
    seed: day.seed,
    scheduledRhymeKey: day.rhymeKey,
    indexRhymeKeys: index.rhymeKeysOf(day.seed),
    detail: message(error),
  };
}
