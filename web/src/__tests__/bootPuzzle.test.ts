import { describe, expect, it } from "vitest";
import { makeTestIndex } from "../../../src/__fixtures__/index.ts";
import { playableSeeds } from "../../../src/curation.ts";
import { parseSchedule, type Schedule } from "../../../src/schedule.ts";
import {
  dailyPuzzle,
  freePlayPuzzle,
  openingPuzzle,
  TUTORIAL_ENABLED,
  tutorialPuzzle,
} from "../bootPuzzle.ts";

const index = makeTestIndex();
const pool = playableSeeds(index, { min: 1, max: 100 });

const SCHEDULED_DATE = "2026-01-01";
const UNSCHEDULED_DATE = "2099-01-01";

const schedule = parseSchedule({
  startDate: SCHEDULED_DATE,
  days: [
    {
      date: SCHEDULED_DATE,
      weekday: "Thu",
      week: 1,
      seed: "ate",
      rhymeKey: "EY T",
      answerCount: 6,
      difficulty: 0,
    },
  ],
}) as Schedule;

const mismatchedSchedule = parseSchedule({
  startDate: SCHEDULED_DATE,
  days: [
    {
      date: SCHEDULED_DATE,
      weekday: "Thu",
      week: 1,
      seed: "nonexistent",
      rhymeKey: "XX X",
      answerCount: 6,
      difficulty: 0,
    },
  ],
}) as Schedule;

describe("tutorialPuzzle", () => {
  it("is always the Tutorial, seeded with ate, no date (GLOSSARY.md)", () => {
    expect(tutorialPuzzle(index)).toEqual({
      kind: "tutorial",
      date: null,
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });
});

describe("dailyPuzzle", () => {
  it("resolves the Daily Puzzle for a scheduled date, pinned to its Rhyme Key", () => {
    expect(dailyPuzzle(index, schedule, SCHEDULED_DATE)).toEqual({
      kind: "daily",
      date: SCHEDULED_DATE,
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });

  it("carries the calendar date on a lap past the first, so two laps stay two Sessions (#257)", () => {
    const week = Array.from({ length: 7 }, (_, i) => ({
      date: `2026-01-0${i + 1}`,
      weekday: (["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"] as const)[i],
      week: 1,
      seed: "ate",
      rhymeKey: "EY T",
      answerCount: 6,
      difficulty: 0,
    }));
    const looping = parseSchedule({ startDate: SCHEDULED_DATE, lapStart: SCHEDULED_DATE, days: week });
    expect(dailyPuzzle(index, looping, "2026-01-08")).toEqual({
      kind: "daily",
      date: "2026-01-08",
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });

  it("is null when the schedule has no entry for the date", () => {
    expect(dailyPuzzle(index, schedule, UNSCHEDULED_DATE)).toBeNull();
  });

  it("is null when there is no schedule at all", () => {
    expect(dailyPuzzle(index, null, SCHEDULED_DATE)).toBeNull();
  });

  it("is null when the schedule names a Seed the index does not carry (schedule/index disagreement)", () => {
    expect(dailyPuzzle(index, mismatchedSchedule, SCHEDULED_DATE)).toBeNull();
  });
});

describe("freePlayPuzzle", () => {
  it("draws a Seed from the pool, dateless, never persisted", () => {
    const opening = freePlayPuzzle(index, pool);
    expect(opening.kind).toBe("free");
    expect(opening.date).toBeNull();
    expect(pool.map((f) => f.rhymeKey)).toContain(opening.seed.rhymeKey);
  });

  it("falls back to the Tutorial Seed when the pool is empty", () => {
    expect(freePlayPuzzle(index, [])).toEqual({
      kind: "free",
      date: null,
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });
});

describe("openingPuzzle: the boot decision table", () => {
  const scheduledDaily = dailyPuzzle(index, schedule, SCHEDULED_DATE);

  it("a first ever visit gets the Daily Puzzle, not the Tutorial", () => {
    expect(openingPuzzle(index, pool, scheduledDaily, true)).toEqual({
      kind: "daily",
      date: SCHEDULED_DATE,
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });

  it("a first ever visit gets Free Play when there is no Daily Puzzle to open", () => {
    const opening = openingPuzzle(index, pool, null, true);
    expect(opening.kind).toBe("free");
    expect(opening.date).toBeNull();
  });

  it("a returning player gets the resolved Daily Puzzle when there is one", () => {
    expect(openingPuzzle(index, pool, scheduledDaily, false)).toEqual({
      kind: "daily",
      date: SCHEDULED_DATE,
      seed: { word: "ate", rhymeKey: "EY T" },
    });
  });

  it("a returning player gets Free Play when there is no Daily Puzzle to open", () => {
    const opening = openingPuzzle(index, pool, null, false);
    expect(opening.kind).toBe("free");
    expect(opening.date).toBeNull();
  });

  it("never opens the Tutorial while it is switched off", () => {
    expect(TUTORIAL_ENABLED).toBe(false);
    for (const firstVisit of [true, false]) {
      for (const daily of [scheduledDaily, null]) {
        expect(openingPuzzle(index, pool, daily, firstVisit).kind).not.toBe("tutorial");
      }
    }
  });

  it("keeps the Tutorial itself intact behind the constant", () => {
    expect(tutorialPuzzle(index).kind).toBe("tutorial");
  });
});
