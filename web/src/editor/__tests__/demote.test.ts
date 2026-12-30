import { describe, expect, it } from "vitest";
import { measureAnswers } from "../../../../src/curation.ts";
import type { Demotion } from "../../../../src/demotions.ts";
import { demotedWords, showsDemotionReassurance, withoutDemoted } from "../demote.ts";
import { retierDay } from "../retier.ts";
import { ATE, buildAteDayIndex, demotionFile, KATE, listsOf, overrideFile, stateFor, words } from "./ateDay.ts";

describe("a demotion takes the word out of the day", () => {
  it("removes a demoted Answer from the list, matching a rebuild", () => {
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    const rebuilt = listsOf(buildAteDayIndex({ demotions: demotionFile(KATE) }), ATE);

    expect(words(lists.answers)).toContain("kate");
    const shown = withoutDemoted(lists, measureAnswers(lists.answers), demotedWords([KATE]));

    expect(words(shown.lists.answers)).toEqual(words(rebuilt.answers));
    expect(words(shown.lists.bonusWords)).toEqual(words(rebuilt.bonusWords));
  });

  it("re-measures the three figures to where a rebuild puts them", () => {
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    const rebuilt = listsOf(buildAteDayIndex({ demotions: demotionFile(KATE) }), ATE);
    const before = measureAnswers(lists.answers);

    const shown = withoutDemoted(lists, before, demotedWords([KATE]));

    expect(shown.facts).toEqual(measureAnswers(rebuilt.answers));
    expect(shown.facts.answerCount).toBe(before.answerCount - 1);
    expect(shown.facts.maxScore).toBeLessThan(before.maxScore);
  });

  it("leaves the figures alone when the demoted word was a Bonus Word", () => {
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    // `sate` is absent from the fixture's prevalence data, so it defaults to a
    // Bonus Word at any Answer line.
    const sate: Demotion = { word: "sate", reason: "not-a-known-word" };
    const rebuilt = listsOf(buildAteDayIndex({ demotions: demotionFile(sate) }), ATE);
    const before = measureAnswers(lists.answers);

    expect(words(lists.bonusWords)).toContain("sate");
    const shown = withoutDemoted(lists, before, demotedWords([sate]));

    expect(words(shown.lists.bonusWords)).toEqual(words(rebuilt.bonusWords));
    expect(shown.facts).toEqual(measureAnswers(rebuilt.answers));
    expect(shown.facts).toEqual(before);
  });

  it("leaves a day with no demotions on it exactly as it arrived", () => {
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    const before = measureAnswers(lists.answers);

    const shown = withoutDemoted(lists, before, demotedWords([]));

    expect(shown.lists).toEqual(lists);
    expect(shown.facts).toBe(before);
  });

  it("ignores a demotion of a word the day does not contain", () => {
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    const before = measureAnswers(lists.answers);

    const shown = withoutDemoted(
      lists,
      before,
      demotedWords([{ word: "algiers", reason: "proper-noun" }]),
    );

    expect(shown.lists).toEqual(lists);
    expect(shown.facts).toBe(before);
  });

  it("composes with a standing Tier verdict, still matching a rebuild of both", () => {
    const overrides = overrideFile("collate,bonus,1.8,2026-08-09T10:00:00.000Z,");
    const built = buildAteDayIndex();
    const lists = listsOf(built, ATE);
    const rebuilt = listsOf(
      buildAteDayIndex({ demotions: demotionFile(KATE), tierOverrides: overrides }),
      ATE,
    );

    const shown = withoutDemoted(lists, measureAnswers(lists.answers), demotedWords([KATE]));
    const retiered = retierDay(shown.lists, stateFor(built, shown.lists, overrides));

    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(words(retiered.bonusWords)).toEqual(words(rebuilt.bonusWords));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
  });
});

describe("the write-failed banner's reassurance", () => {
  it("is withheld when the refusal is a 409 for a word already demoted", () => {
    expect(showsDemotionReassurance(true)).toBe(false);
  });

  it("is shown for every other refusal — 400, 413, 500", () => {
    expect(showsDemotionReassurance(false)).toBe(true);
  });
});
