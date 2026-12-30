import { describe, expect, it } from "vitest";
import type { ScheduledDayReadout } from "../../../../scripts/editor/editorDay.ts";
import { measureAnswers } from "../../../../src/curation.ts";
import type { RhymeIndex } from "../../../../src/rhymeIndex.ts";
import { correctedDay } from "../correctedDay.ts";
import { ATE, buildAteDayIndex, DATE, demotionFile, KATE, listsOf, overrideFile, stateFor, words } from "./ateDay.ts";

function readoutFor(built: RhymeIndex, date = DATE): ScheduledDayReadout {
  const lists = listsOf(built, ATE);
  const facts = measureAnswers(lists.answers);
  return {
    outcome: "day",
    date,
    weekday: "Sun",
    week: 1,
    seed: ATE.seed,
    seedRespelling: "ayt",
    rhymeKey: ATE.key,
    facts,
    drift: {
      date,
      weekday: "Sun",
      seed: ATE.seed,
      rhymeKey: ATE.key,
      recorded: { answerCount: facts.answerCount, difficulty: facts.difficulty },
      recomputed: facts,
      weekdayBand: { weekday: "Sun", min: 0, max: 1 },
      sizeBand: { min: 1, max: 500 },
      drifted: false,
      reasons: [],
    },
    answers: lists.answers,
    bonusWords: lists.bonusWords,
  };
}

describe("a day nobody has corrected", () => {
  it("shows the readout's own words and figures, and has not moved", () => {
    const readout = readoutFor(buildAteDayIndex());
    const corrected = correctedDay(readout, null, null);

    expect(words(corrected.answers)).toEqual(words(readout.answers));
    expect(words(corrected.bonusWords)).toEqual(words(readout.bonusWords));
    expect(corrected.facts).toBe(readout.facts);
    expect(corrected.moved).toBe(false);
  });

  it("carries no verdict on any word, because no state has been applied", () => {
    const corrected = correctedDay(readoutFor(buildAteDayIndex()), null, null);

    expect(corrected.answers.length).toBeGreaterThan(5);
    const all = [...corrected.answers, ...corrected.bonusWords];
    expect(all.every((w) => w.verdict === null)).toBe(true);
  });

  it("has not moved when a live state stands over it with nothing in it", () => {
    const built = buildAteDayIndex();
    const readout = readoutFor(built);
    const state = stateFor(built, listsOf(built, ATE), "");

    const corrected = correctedDay(readout, state, { standing: [] });

    expect(corrected.facts).toEqual(readout.facts);
    expect(corrected.facts.difficulty).toBe(readout.facts.difficulty);
    expect(corrected.moved).toBe(false);
  });
});

describe("a picker state fetched for another day", () => {
  it("is not applied, leaving the day as if no state had arrived at all", () => {
    const built = buildAteDayIndex();
    const readout = readoutFor(built, "2026-08-10");
    const file = overrideFile("collate,bonus,1.8,2026-08-09T10:00:00.000Z,");
    const yesterday = stateFor(built, listsOf(built, ATE), file, { date: "2026-08-09" });

    const corrected = correctedDay(readout, yesterday, null);
    const untouched = correctedDay(readout, null, null);

    expect(words(corrected.answers)).toContain("collate");
    expect(words(corrected.answers)).toEqual(words(untouched.answers));
    expect(words(corrected.bonusWords)).toEqual(words(untouched.bonusWords));
    expect(corrected.facts).toEqual(untouched.facts);
    expect(corrected.moved).toBe(false);
  });
});

describe("the two corrections composed", () => {
  it("drops a word that is both demoted and judged, and matches a rebuild of both", () => {
    const overrides = overrideFile("kate,bonus,2.5,2026-08-09T10:00:00.000Z,");
    const built = buildAteDayIndex();
    const readout = readoutFor(built);
    const rebuilt = listsOf(buildAteDayIndex({ demotions: demotionFile(KATE), tierOverrides: overrides }), ATE);

    const corrected = correctedDay(
      readout,
      stateFor(built, listsOf(built, ATE), overrides),
      { standing: [KATE] },
    );

    expect(words(readout.answers)).toContain("kate");
    expect(words(corrected.answers)).not.toContain("kate");
    expect(words(corrected.bonusWords)).not.toContain("kate");
    expect(words(corrected.answers)).toEqual(words(rebuilt.answers));
    expect(words(corrected.bonusWords)).toEqual(words(rebuilt.bonusWords));
    expect(corrected.facts).toEqual(measureAnswers(rebuilt.answers));
    expect(corrected.moved).toBe(true);
  });

  it("moves the day on a Tier verdict alone, to where a rebuild would put it", () => {
    const overrides = overrideFile("collate,bonus,1.8,2026-08-09T10:00:00.000Z,");
    const built = buildAteDayIndex();
    const readout = readoutFor(built);
    const rebuilt = listsOf(buildAteDayIndex({ tierOverrides: overrides }), ATE);

    const corrected = correctedDay(readout, stateFor(built, listsOf(built, ATE), overrides), null);

    expect(words(corrected.bonusWords)).toContain("collate");
    expect(words(corrected.answers)).toEqual(words(rebuilt.answers));
    expect(corrected.facts).toEqual(measureAnswers(rebuilt.answers));
    expect(corrected.moved).toBe(true);
  });

  it("moves the day on a demotion alone, with no picker state in sight", () => {
    const rebuilt = listsOf(buildAteDayIndex({ demotions: demotionFile(KATE) }), ATE);

    const corrected = correctedDay(readoutFor(buildAteDayIndex()), null, { standing: [KATE] });

    expect(words(corrected.answers)).toEqual(words(rebuilt.answers));
    expect(corrected.facts).toEqual(measureAnswers(rebuilt.answers));
    expect(corrected.moved).toBe(true);
  });

  it("has not moved when the demoted word was a Bonus Word", () => {
    const built = buildAteDayIndex();
    const readout = readoutFor(built);
    const bonus = readout.bonusWords[0]!.word;

    const corrected = correctedDay(readout, null, { standing: [{ word: bonus, reason: "not-a-known-word" }] });

    expect(words(corrected.bonusWords)).not.toContain(bonus);
    expect(corrected.facts).toEqual(readout.facts);
    expect(corrected.moved).toBe(false);
  });
});
