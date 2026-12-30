import { vi } from "vitest";

type Curation = typeof import("../../../src/curation.ts");

/** The fixture index is too small for the shipped size band, so Free Play is given the `ate` family alone. */
export async function curationWithOnlyAte(importOriginal: <T>() => Promise<T>): Promise<Curation> {
  const curation = await importOriginal<Curation>();
  return {
    ...curation,
    playableSeeds: (index) =>
      curation.playableSeeds(index, { min: 1, max: 1000 }).filter((seed) => seed.representative === "ate"),
  };
}

/** Puts today before the Schedule begins, so the game opens on a Puzzle the test index holds. */
export function setTodayBeforeSchedule(): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2000, 0, 1));
}
