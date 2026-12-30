import type { FamilyEntry } from "../../src/curation.ts";
import type { RhymeIndex, SeedWord } from "../../src/rhymeIndex.ts";
import { parseSchedule, seedForDate, type Schedule } from "../../src/schedule.ts";
import scheduleArtifact from "../../data/schedule.json";

/** Three kinds, not two: the Tutorial and Free Play are both dateless, so a date cannot tell them apart. */
export type PuzzleKind = "daily" | "tutorial" | "free";

export interface OpeningPuzzle {
  kind: PuzzleKind;
  /** Only a `daily` Puzzle has one; the others are never saved. */
  date: string | null;
  seed: SeedWord;
}

const TUTORIAL_SEED = "ate";

/**
 * Off for the playtest. A constant rather than a deleted branch, so the dormant
 * Tutorial path is not dead code to tidy away. Turning it on brings back a known
 * contradiction: the Tutorial shows Score and Rank, though GLOSSARY.md calls it
 * unscored.
 */
export const TUTORIAL_ENABLED = false;

export const SCHEDULE: Schedule | null = parseSchedule(scheduleArtifact);

export function tutorialPuzzle(index: RhymeIndex): OpeningPuzzle {
  return { kind: "tutorial", date: null, seed: index.pinSeed(TUTORIAL_SEED) };
}

/** Pinned to the family's own Rhyme Key, so an ambiguous representative cannot misfire. */
function drawFreeSeed(index: RhymeIndex, pool: readonly FamilyEntry[]): SeedWord {
  if (pool.length === 0) return index.pinSeed(TUTORIAL_SEED);
  const family = pool[Math.floor(Math.random() * pool.length)]!;
  return { word: family.representative, rhymeKey: family.rhymeKey };
}

export function freePlayPuzzle(index: RhymeIndex, pool: readonly FamilyEntry[]): OpeningPuzzle {
  return { kind: "free", date: null, seed: drawFreeSeed(index, pool) };
}

/** Null before the Schedule begins, or when the index lacks the day's Seed Word. */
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
    // Silent in production, since free play beats a white screen.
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

export function openingPuzzle(
  index: RhymeIndex,
  pool: readonly FamilyEntry[],
  daily: OpeningPuzzle | null,
  firstVisit: boolean,
): OpeningPuzzle {
  if (TUTORIAL_ENABLED && firstVisit) return tutorialPuzzle(index);
  return daily ?? freePlayPuzzle(index, pool);
}
