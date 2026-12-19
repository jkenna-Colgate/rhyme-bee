/**
 * The Continuity check: every scheduled day's Seed Word must pin to its Rhyme
 * Key, or the day is silently served as Free Play. Run over every place, past
 * ones too, since each comes round on the next lap. A failing day is repaired by
 * the first step that works: the same Seed Word on its current Rhyme Key (of
 * several, the one with most Answers the Schedule does not hold), else the
 * family's lead word that passes the Seed Word test, else Free Play, counted.
 *
 * The one-place rule is only reported (ADR-0012, amended 2026-10-27): a candidate
 * colliding with nothing is preferred, else the first that pins is taken. Nothing
 * throws for a failing day: an unattended build that blocks never unblocks.
 */

import type { RhymeKey } from "./phonology.ts";
import type { RhymeFamily, RhymeIndex } from "./rhymeIndex.ts";
import { measureAnswers } from "./curation.ts";
import type { ScheduleDay } from "./schedule.ts";
import { seedWordFor, seedWordTestLine, testSeedWord } from "./seedWord.ts";

/** A day the check re-pinned, as recorded before and as written after. */
export interface DayRepair {
  date: string;
  step: 1 | 2;
  before: ScheduleDay;
  after: ScheduleDay;
}

/** A day no step could repair: it is served as Free Play until someone acts. */
export interface FreePlayDay {
  date: string;
  seed: string;
  rhymeKey: RhymeKey;
  /** What the index said when the recorded pair was pinned, kept verbatim. */
  detail: string;
}

/** A Seed Word, Rhyme Key or Puzzle holding two places. A Puzzle's `value` names its keys, the one way two days share it without sharing a key. */
export interface PlaceCollision {
  kind: "seed" | "rhymeKey" | "answers";
  value: string;
  /** Every date it holds, in Schedule order. */
  dates: string[];
}

export interface ContinuityReport {
  /** Every day, with each repair applied and every other day untouched. */
  days: ScheduleDay[];
  repairs: DayRepair[];
  freePlay: FreePlayDay[];
  /** Reported and never repaired: filling a place is its own build. */
  collisions: PlaceCollision[];
}

/** Null when the test is off or the Seed Word passes it on the key; otherwise the test's sentence. */
function testFailure(index: RhymeIndex, seed: string, rhymeKey: RhymeKey, options: ContinuityOptions): string | null {
  if (!options.seedWordTest) return null;
  const test = testSeedWord(index, seed, rhymeKey);
  return test.passes ? null : seedWordTestLine(seed, rhymeKey, test);
}

/** Null when the pair pins; otherwise what the index said, verbatim. */
export function pinFailure(index: RhymeIndex, seed: string, rhymeKey: RhymeKey): string | null {
  try {
    index.pinSeed(seed, rhymeKey);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export interface ContinuityOptions {
  /**
   * Also fail a day whose Seed Word pins but fails the Seed Word test, and hold
   * step 1 to it. Off at the build (ADR-0012, amended 2026-10-14). Step 2 runs
   * the test either way, since its lead word joins the Schedule.
   */
  seedWordTest?: boolean;
  /** `Schedule.lapStart`. A day before it is a spare: still repaired, but it holds no place, so its Seed Word is free. */
  lapStart?: string;
}

export function checkContinuity(
  days: readonly ScheduleDay[],
  index: RhymeIndex,
  options: ContinuityOptions = {},
): ContinuityReport {
  const families = [...index.families().values()];
  const repaired = [...days];
  const repairs: DayRepair[] = [];
  const freePlay: FreePlayDay[] = [];
  const puzzleOf = puzzleReader(index);
  const holdsPlace = (day: ScheduleDay) => options.lapStart === undefined || day.date >= options.lapStart;

  repaired.forEach((day, i) => {
    const failure = pinFailure(index, day.seed, day.rhymeKey) ?? testFailure(index, day.seed, day.rhymeKey, options);
    if (failure === null) return;

    // The most Answers first. A word may be in several: glide-r files `power` under `AW ER` and `AW R`.
    const holding = families
      .filter((f) => f.members.some((m) => m.word === day.seed))
      .sort((a, b) => answersIn(b) - answersIn(a));
    const recorded = families.find((f) => f.rhymeKey === day.rhymeKey);
    // A Seed still in the family on its recorded key has just failed there (it is
    // no longer heard one way): the day keeps its key and goes to step 2.
    const keyStands = recorded !== undefined && holding.includes(recorded);

    // Step 2's family is the one on the recorded key while the Seed is in it, so
    // the day keeps its Puzzle; else those the Seed moved to; else, for a Seed the
    // index no longer holds, whatever it still files on the recorded key.
    const step2Families = keyStands ? [recorded] : holding.length > 0 ? holding : recorded ? [recorded] : [];
    const candidates: { step: 1 | 2; seed: string; rhymeKey: RhymeKey }[] = [
      ...(keyStands ? [] : holding.map((f) => ({ step: 1 as const, seed: day.seed, rhymeKey: f.rhymeKey }))),
      ...step2Families.flatMap((f) => {
        // The best-ranked word passing the Seed Word test, which also keeps an
        // Unconfirmed Rhyme out. Step 1 keeps the day's own Seed Word, which the
        // build reports instead if it is listed.
        const seed = seedWordFor(f.members.map((m) => m.word), index, f.rhymeKey);
        return seed === null ? [] : [{ step: 2 as const, seed, rhymeKey: f.rhymeKey }];
      }),
    ]
      .filter((c) => c.step === 2 || testFailure(index, c.seed, c.rhymeKey, options) === null)
      .filter((c) => pinFailure(index, c.seed, c.rhymeKey) === null);

    // Another day is read as it stands, an earlier repair included.
    const collides = (seed: string, rhymeKey: RhymeKey): boolean => {
      const answers = puzzleOf(seed, rhymeKey);
      return repaired.some(
        (d, j) =>
          j !== i &&
          holdsPlace(d) &&
          (d.seed === seed || d.rhymeKey === rhymeKey || (answers !== null && puzzleOf(d.seed, d.rhymeKey) === answers)),
      );
    };
    const chosen = candidates.find((c) => !collides(c.seed, c.rhymeKey)) ?? candidates[0];
    if (chosen !== undefined) {
      const after = rePin(index, day, chosen.seed, chosen.rhymeKey);
      repaired[i] = after;
      repairs.push({ date: day.date, step: chosen.step, before: day, after });
      return;
    }

    freePlay.push({ date: day.date, seed: day.seed, rhymeKey: day.rhymeKey, detail: failure });
  });

  return { days: repaired, repairs, freePlay, collisions: collisionsIn(repaired.filter(holdsPlace), puzzleOf) };
}

/** A day's Puzzle as one string, the Seed Word with its Answers; null for a pair that does not pin. */
function puzzleReader(index: RhymeIndex): (seed: string, rhymeKey: RhymeKey) => string | null {
  const seen = new Map<string, string | null>();
  return (seed, rhymeKey) => {
    const pair = `${seed}|${rhymeKey}`;
    if (!seen.has(pair)) {
      let answers: string | null = null;
      try {
        const puzzle = index.buildPuzzle(index.pinSeed(seed, rhymeKey));
        answers = [seed, ...puzzle.answers.map((a) => a.word)].sort().join(" ");
      } catch {
        // A pair that does not pin is no Puzzle, and shares none.
      }
      seen.set(pair, answers);
    }
    return seen.get(pair) ?? null;
  };
}

/** How many of a family's words are Answers, which is how step 1 ranks a Seed's keys. */
function answersIn(family: RhymeFamily): number {
  return family.members.filter((m) => m.tier === "answer").length;
}

/**
 * No Seed Word, Rhyme Key or Puzzle holds two places. Puzzles are compared too,
 * because an appending Normalisation can file one family under two key spellings
 * (`purifier` on `AY ER`, `expire` on `AY R`). Run over the Schedule as repaired,
 * and only over days that hold a place.
 */
function collisionsIn(
  days: readonly ScheduleDay[],
  puzzleOf: (seed: string, rhymeKey: RhymeKey) => string | null,
): PlaceCollision[] {
  const collisions: PlaceCollision[] = [];
  const group = (keyOf: (day: ScheduleDay) => string | null) => {
    const groups = new Map<string, ScheduleDay[]>();
    for (const day of days) {
      const key = keyOf(day);
      if (key !== null) groups.set(key, [...(groups.get(key) ?? []), day]);
    }
    return [...groups.values()].filter((held) => held.length > 1);
  };
  for (const kind of ["seed", "rhymeKey"] as const) {
    for (const held of group((day) => day[kind])) {
      collisions.push({ kind, value: held[0]![kind], dates: held.map((d) => d.date) });
    }
  }
  for (const held of group((day) => puzzleOf(day.seed, day.rhymeKey))) {
    const keys = [...new Set(held.map((d) => d.rhymeKey))];
    if (keys.length > 1) collisions.push({ kind: "answers", value: keys.join(" / "), dates: held.map((d) => d.date) });
  }
  return collisions;
}

/** The one-place check alone, for a Seed Word joining the Schedule against the places already given. */
export function placeCollisions(days: readonly ScheduleDay[], index: RhymeIndex): PlaceCollision[] {
  return collisionsIn(days, puzzleReader(index));
}

/** The day on a new pair, keeping its date, weekday and week, with figures re-measured to the Schedule's precision. */
export function rePin(index: RhymeIndex, day: ScheduleDay, seed: string, rhymeKey: RhymeKey): ScheduleDay {
  const facts = measureAnswers(index.buildPuzzle(index.pinSeed(seed, rhymeKey)).answers);
  return {
    ...day,
    seed,
    rhymeKey,
    answerCount: facts.answerCount,
    difficulty: Number(facts.difficulty.toFixed(4)),
  };
}

/** What the build prints: what was repaired and by which step, what is Free Play, what holds two places. */
export function continuityLines(report: ContinuityReport): string[] {
  const { days, repairs, freePlay, collisions } = report;
  if (repairs.length === 0 && freePlay.length === 0 && collisions.length === 0) {
    return [
      `Continuity: all ${days.length} scheduled days pin; no Seed Word or Rhyme Key holds two places.`,
    ];
  }

  const lines = [
    `Continuity: ${days.length} scheduled days, ${repairs.length + freePlay.length} failed to pin; ` +
      `${repairs.length} repaired, ${freePlay.length} Free Play.`,
  ];
  for (const { date, step, before, after } of repairs) {
    const figures =
      before.answerCount === after.answerCount && before.difficulty === after.difficulty
        ? "figures unchanged"
        : `${before.answerCount} -> ${after.answerCount} Answers, ` +
          `Difficulty ${before.difficulty} -> ${after.difficulty}`;
    lines.push(
      `  repaired ${date} by step ${step}: ${before.seed} on ${before.rhymeKey} -> ` +
        `${after.seed} on ${after.rhymeKey} (${figures})`,
    );
  }
  for (const { date, seed, rhymeKey, detail } of freePlay) {
    lines.push(`  Free Play ${date}: ${seed} on ${rhymeKey}. ${detail}`);
  }
  const seedOn = new Map(days.map((d) => [d.date, d.seed]));
  for (const { kind, value, dates } of collisions) {
    const what =
      kind === "answers"
        ? `the same Answers, on ${value}, hold`
        : `${kind === "seed" ? "Seed Word" : "Rhyme Key"} ${value} holds`;
    const held = dates.map((date) => `${date} (${seedOn.get(date)})`).join(", ");
    lines.push(`  one-place: ${what} ${dates.length} places: ${held}`);
  }
  return lines;
}
