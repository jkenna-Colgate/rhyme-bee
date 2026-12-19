/**
 * The Seed Word test over every place in the Schedule. A failing day goes through
 * the Continuity repair with the test on; there is no second path. The re-rank
 * (`reRank`) is not a gate and ran once: it moved passing days on a secondary
 * stress to the family's main-stress word (`makeup` to `cup`), and some picks were
 * then corrected by hand, so a later re-rank would undo them. A day whose family
 * has only inflections on the main stress (`breathtaking`) keeps its Seed Word,
 * and a word another day holds is passed over.
 */

import { checkContinuity, pinFailure, rePin, type FreePlayDay } from "./continuity.ts";
import { carriesMainStress, rankSeedWords } from "./curation.ts";
import type { RhymeIndex } from "./rhymeIndex.ts";
import type { ScheduleDay } from "./schedule.ts";
import { testSeedWord } from "./seedWord.ts";

/** Why a day's Seed Word changed. */
export type SeedWordChangeReason =
  | "re-ranked"
  | "not-heard-one-way"
  | "not-an-answer"
  | "unconfirmed-rhyme"
  | "did-not-pin";

export interface SeedWordChange {
  date: string;
  why: SeedWordChangeReason;
  before: ScheduleDay;
  after: ScheduleDay;
}

export interface SeedWordRun {
  /** Every day, with each change applied. */
  days: ScheduleDay[];
  changes: SeedWordChange[];
  /** Days nothing could repair, counted against Continuity. */
  freePlay: FreePlayDay[];
}

export interface SeedWordRunOptions {
  /** Also re-seed a passing day on a secondary stress, as the one re-rank did. Off unless named. */
  reRank?: boolean;
}

export function runSeedWordTest(
  days: readonly ScheduleDay[],
  index: RhymeIndex,
  options: SeedWordRunOptions = {},
): SeedWordRun {
  const repaired = checkContinuity(days, index, { seedWordTest: true });
  const changes: SeedWordChange[] = repaired.repairs.map(({ date, before, after }) => ({
    date,
    why: failureOf(index, before),
    before,
    after,
  }));

  const result = [...repaired.days];
  if (options.reRank) {
    result.forEach((day, i) => {
      if (repaired.repairs.some((r) => r.date === day.date)) return;
      if (repaired.freePlay.some((f) => f.date === day.date)) return;
      if (carriesMainStress(index, day.seed, day.rhymeKey)) return;

      const heldElsewhere = new Set(result.filter((_, j) => j !== i).map((d) => d.seed));
      const words = index.familyOf(day.rhymeKey).members.map((m) => m.word);
      const pick = rankSeedWords(words, index, day.rhymeKey).find(
        (w) => !heldElsewhere.has(w) && testSeedWord(index, w, day.rhymeKey).passes,
      );
      if (pick === undefined || pick === day.seed || !carriesMainStress(index, pick, day.rhymeKey)) return;

      const after = rePin(index, day, pick, day.rhymeKey);
      result[i] = after;
      changes.push({ date: day.date, why: "re-ranked", before: day, after });
    });
  }

  changes.sort((a, b) => a.date.localeCompare(b.date));
  return { days: result, changes, freePlay: repaired.freePlay };
}

/** The part of the test the day's recorded Seed Word failed, or that it no longer pinned. */
function failureOf(index: RhymeIndex, day: ScheduleDay): SeedWordChangeReason {
  if (pinFailure(index, day.seed, day.rhymeKey) !== null) return "did-not-pin";
  const test = testSeedWord(index, day.seed, day.rhymeKey);
  // A repair is made only for a day that failed, so a pass here cannot happen.
  return test.passes ? "did-not-pin" : test.reason;
}
