/**
 * Which Puzzle a player opens: the Daily Puzzle for their local date, or Free
 * Play when the schedule has nothing for it. Every Seed is pinned to a
 * `SeedWord` here, at this one boundary.
 */

import type { FamilyEntry } from "../../src/curation.ts";
import type { RhymeIndex, SeedWord } from "../../src/rhymeIndex.ts";
import { parseSchedule, seedForDate, type Schedule } from "../../src/schedule.ts";
import scheduleArtifact from "../../data/schedule.json";

/** Three kinds, not two: the Tutorial and Free Play are both dateless, so a date cannot tell them apart. */
export type PuzzleKind = "daily" | "tutorial" | "free";

export interface OpeningPuzzle {
  kind: PuzzleKind;
  /** The date the Session is saved under. Only a `daily` Puzzle has one; the others are never saved. */
  date: string | null;
  seed: SeedWord;
}

/** The Tutorial, the first-run Puzzle, is always seeded with `ate` (GLOSSARY.md). */
const TUTORIAL_SEED = "ate";

/**
 * Whether a first visit opens the Tutorial; off for the playtest. A constant
 * rather than a deleted branch, so the dormant Tutorial path is not dead code
 * to tidy away. Turning it on brings back a known contradiction: the Tutorial
 * shows Score and Rank, though GLOSSARY.md calls it unscored.
 */
export const TUTORIAL_ENABLED = false;

/** The reviewed schedule, which ships inside the bundle, so there is no fetch. */
export const SCHEDULE: Schedule | null = parseSchedule(scheduleArtifact);

/** The Tutorial: seeded with `ate`, no date, not persisted (GLOSSARY.md). */
export function tutorialPuzzle(index: RhymeIndex): OpeningPuzzle {
  return { kind: "tutorial", date: null, seed: index.pinSeed(TUTORIAL_SEED) };
}

/**
 * A free-play draw, pinned to the family's own Rhyme Key so an ambiguous
 * representative cannot misfire. An empty pool falls back to the Tutorial Seed.
 */
function drawFreeSeed(index: RhymeIndex, pool: readonly FamilyEntry[]): SeedWord {
  if (pool.length === 0) return index.pinSeed(TUTORIAL_SEED);
  const family = pool[Math.floor(Math.random() * pool.length)]!;
  return { word: family.representative, rhymeKey: family.rhymeKey };
}

/** Free Play: a random draw, dateless, never persisted. */
export function freePlayPuzzle(index: RhymeIndex, pool: readonly FamilyEntry[]): OpeningPuzzle {
  return { kind: "free", date: null, seed: drawFreeSeed(index, pool) };
}

/** The Daily Puzzle for the local date, or null before the Schedule begins or when the index lacks its Seed. */
export function dailyPuzzle(
  index: RhymeIndex,
  schedule: Schedule | null,
  date: string,
): OpeningPuzzle | null {
  const scheduled = seedForDate(schedule, date);
  if (scheduled === null) return null;
  try {
    return { kind: "daily", date, seed: index.pinSeed(scheduled.word, scheduled.rhymeKey) };
  } catch (err) {
    // Silent in production, since free play beats a white screen; in
    // development it is a schedule and index out of step.
    if (import.meta.env.DEV) {
      console.warn(
        `[rhyme-bee] schedule/index mismatch for ${date}: the index does not carry ` +
          `Seed Word "${scheduled.word}" on Rhyme Key ${scheduled.rhymeKey}. ` +
          `Falling back to free play. Rebuild the index, or rebuild the schedule ` +
          `against this index.`,
        err,
      );
    }
    return null;
  }
}

/**
 * The Puzzle a player lands on. Takes `daily` already resolved because the
 * caller needs it again for the control back to today's Puzzle.
 */
export function openingPuzzle(
  index: RhymeIndex,
  pool: readonly FamilyEntry[],
  daily: OpeningPuzzle | null,
  firstVisit: boolean,
): OpeningPuzzle {
  if (TUTORIAL_ENABLED && firstVisit) return tutorialPuzzle(index);
  return daily ?? freePlayPuzzle(index, pool);
}
