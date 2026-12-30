/**
 * Every place is checked, past ones too, since each comes round on the next lap (ADR-0012). Nothing
 * throws for a failing day: an unattended build that blocks never unblocks.
 */

import type { RhymeKey } from "./phonology.ts";
import type { RhymeFamily, RhymeIndex } from "./rhymeIndex.ts";
import { measureAnswers } from "./curation.ts";
import type { ScheduleDay } from "./schedule.ts";
import { seedWordFor, seedWordTestLine, testSeedWord } from "./seedWord.ts";

export interface DayRepair {
  date: string;
  /** 1: the same Seed Word on its current Rhyme Key. 2: the family's lead word. */
  step: 1 | 2;
  before: ScheduleDay;
  after: ScheduleDay;
}

export interface FreePlayDay {
  date: string;
  seed: string;
  rhymeKey: RhymeKey;
  detail: string;
}

/** For `answers`, `value` names the Rhyme Keys, the one way two days share a Puzzle without sharing a key. */
export interface PlaceCollision {
  kind: "seed" | "rhymeKey" | "answers";
  value: string;
  dates: string[];
}

export interface ContinuityReport {
  days: ScheduleDay[];
  repairs: DayRepair[];
  freePlay: FreePlayDay[];
  /** Reported and never repaired (ADR-0012, amended 2026-10-27). */
  collisions: PlaceCollision[];
}

function testFailure(index: RhymeIndex, seed: string, rhymeKey: RhymeKey, options: ContinuityOptions): string | null {
  if (!options.seedWordTest) return null;
  const test = testSeedWord(index, seed, rhymeKey);
  return test.passes ? null : seedWordTestLine(seed, rhymeKey, test);
}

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
   * Off at the build (ADR-0012, amended 2026-10-14). Step 2 runs the test either way, since its lead
   * word joins the Schedule.
   */
  seedWordTest?: boolean;
  /** A day before it is a spare: still repaired, but it holds no place, so its Seed Word is free. */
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

    // A word may be in several: glide-r files `power` under `AW ER` and `AW R`.
    const holding = families
      .filter((f) => f.members.some((m) => m.word === day.seed))
      .sort((a, b) => answersIn(b) - answersIn(a));
    const recorded = families.find((f) => f.rhymeKey === day.rhymeKey);
    // A Seed still in the family on its recorded key has just failed there: the day keeps its key
    // and goes to step 2.
    const keyStands = recorded !== undefined && holding.includes(recorded);

    // The recorded family keeps the day its Puzzle; else those the Seed moved to; else, for a Seed
    // the index no longer holds, whatever it still files on the recorded key.
    const step2Families = keyStands ? [recorded] : holding.length > 0 ? holding : recorded ? [recorded] : [];
    const candidates: { step: 1 | 2; seed: string; rhymeKey: RhymeKey }[] = [
      ...(keyStands ? [] : holding.map((f) => ({ step: 1 as const, seed: day.seed, rhymeKey: f.rhymeKey }))),
      ...step2Families.flatMap((f) => {
        const seed = seedWordFor(f.members.map((m) => m.word), index, f.rhymeKey);
        return seed === null ? [] : [{ step: 2 as const, seed, rhymeKey: f.rhymeKey }];
      }),
    ]
      .filter((c) => c.step === 2 || testFailure(index, c.seed, c.rhymeKey, options) === null)
      .filter((c) => pinFailure(index, c.seed, c.rhymeKey) === null);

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

function answersIn(family: RhymeFamily): number {
  return family.members.filter((m) => m.tier === "answer").length;
}

/**
 * Puzzles are compared too, because an appending Normalisation can file one family under two key
 * spellings (`purifier` on `AY ER`, `expire` on `AY R`).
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

export function placeCollisions(days: readonly ScheduleDay[], index: RhymeIndex): PlaceCollision[] {
  return collisionsIn(days, puzzleReader(index));
}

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
