import type { RhymeKey } from "../../src/phonology.ts";
import type { PuzzleEntry, RhymeIndex } from "../../src/rhymeIndex.ts";
import type { Scorable } from "../../src/scoring.ts";
import { measureAnswers } from "../../src/curation.ts";
import {
  checkDayDrift,
  scheduleBands,
  scheduledDayFor,
  type DayDrift,
  type PuzzleFacts,
  type Schedule,
  type ScheduleDay,
  type Weekday,
} from "../../src/schedule.ts";
import { message } from "./errorMessage.ts";

/** Not a `PuzzleEntry`: the pronunciation and respelling would bloat a payload re-read on every Submit. */
export interface DayWord extends Scorable {
  word: string;
}

export interface ScheduledDayReadout {
  outcome: "day";
  date: string;
  weekday: Weekday;
  week: number;
  seed: string;
  seedRespelling: string;
  rhymeKey: RhymeKey;
  facts: PuzzleFacts;
  drift: DayDrift;
  answers: DayWord[];
  bonusWords: DayWord[];
}

export interface UnscheduledDateReadout {
  outcome: "not-scheduled";
  date: string;
  firstDate: string;
}

/** Both sides are named, because the repair chooses between them. */
export interface UnpinnableDayReadout {
  outcome: "unpinnable";
  date: string;
  weekday: Weekday;
  week: number;
  seed: string;
  scheduledRhymeKey: RhymeKey;
  indexRhymeKeys: RhymeKey[];
  detail: string;
}

export type DayReadout = ScheduledDayReadout | UnscheduledDateReadout | UnpinnableDayReadout;

/** `openIndex` is not called for a date off the run, so a mistyped date is answered without loading the artifact. */
export function readScheduledDay(
  openIndex: () => RhymeIndex,
  schedule: Schedule,
  date: string,
): DayReadout {
  const listed = scheduledDayFor(schedule, date);
  if (listed === null) {
    return { outcome: "not-scheduled", date, firstDate: schedule.days[0]!.date };
  }
  // A date past the first lap reads as the day it repeats, under its own date.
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
