/** Every scheduled day with its Puzzle's Answers in the built index, for the Tier sitting and the week re-sort. */

import type { RhymeKey } from "../../src/phonology.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import type { ScheduleDay } from "../../src/schedule.ts";
import type { SittingDay } from "../../src/tierSitting.ts";

export function sittingDays(index: RhymeIndex, days: readonly ScheduleDay[]): SittingDay[] {
  return days.map((d) => {
    const puzzle = index.buildPuzzle(index.pinSeed(d.seed, d.rhymeKey as RhymeKey));
    return {
      date: d.date,
      week: d.week,
      seedWord: d.seed,
      rhymeKey: d.rhymeKey,
      seedKnownness: index.tierOf(d.seed).knownness,
      answers: puzzle.answers.map((a) => ({ word: a.word, length: a.length, knownness: a.knownness })),
    };
  });
}
