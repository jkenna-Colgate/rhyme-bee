import { describe, expect, it } from "vitest";
import { DEFAULT_SCORING_CONFIG, isRare } from "../scoring.ts";
import { isTiered } from "../verdict.ts";
import { KNOWNNESS_THRESHOLD, makeTestIndex } from "../__fixtures__/index.ts";
import { makeShortPluralIndex } from "../__fixtures__/shortPlurals.ts";

const index = makeTestIndex();
const ate = index.pinSeed("ate");

describe("the ADR-0003 anchor, as a test", () => {
  // A player hunting rhymes for `facility` will produce `docility` (1.03); `servility` (0.84) they recognise
  // and will not produce. The line is 1.00 (ADR-0003).
  const facility = index.pinSeed("facility");

  it("ranks docility as an Answer and servility as a Bonus Word", () => {
    expect(index.adjudicate(facility, "docility").outcome).toBe("answer");
    expect(index.adjudicate(facility, "servility").outcome).toBe("bonus");
  });

  it("makes docility a rare Answer, so it earns the rare bonus", () => {
    const { knownness } = index.tierOf("docility");
    expect(isRare(knownness, DEFAULT_SCORING_CONFIG)).toBe(true);
    expect(isRare(index.tierOf("facility").knownness, DEFAULT_SCORING_CONFIG)).toBe(false);
  });
});

describe("lemmatise before the knownness lookup, not before rhyme matching", () => {
  it("treats gates as an Answer via its lemma gate, not a Bonus", () => {
    // `gates` has no prevalence row: the data lists the lemma, `gate`.
    const verdict = index.adjudicate(index.pinSeed("plates"), "gates");
    expect(verdict.outcome).toBe("answer");
  });
});

describe("a word with no row of its own reads as its best-known stem (#313)", () => {
  // Real prevalence values, so the stems compete as they do in the built index.
  const stems = makeTestIndex({
    prevalence: [
      ["bus", 2.227], ["buss", 0.010],
      ["cure", 2.576], ["cur", 0.403],
      ["ache", 2.167], ["ach", -0.346],
    ],
  });

  it.each([
    ["bussed", "bus"],
    ["cured", "cure"],
    ["ached", "ache"],
  ])("reads %j as %j, the best-known stem, not the first one the lemmatiser finds", (form, stem) => {
    expect(stems.tierOf(form)).toEqual(stems.tierOf(stem));
  });

  it("keeps a word's own row over a better-known stem", () => {
    const own = makeTestIndex({ prevalence: [["cured", 0.5], ["cure", 2.576]] });
    expect(own.tierOf("cured")).toEqual({ tier: "bonus", knownness: 0.5 });
  });

  it("still reads dying as die, not dye", () => {
    const dying = makeTestIndex({ prevalence: [["die", 2.334], ["dye", 2.245]] });
    expect(dying.tierOf("dying").knownness).toBe(2.334);
  });

  it.each([
    ["hissed", "hiss", "his"],
    ["severed", "sever", "severe"],
    ["canvassed", "canvass", "canvas"],
  ])("reads %j as %j, its stem exception, and not as the better-known %j", (form, stem, wrong) => {
    const excepted = makeTestIndex({
      prevalence: [["hiss", 2.031], ["his", 2.352], ["sever", 1.913], ["severe", 2.346],
        ["canvass", 1.043], ["canvas", 2.240]],
    });
    expect(excepted.tierOf(form)).toEqual(excepted.tierOf(stem));
    expect(excepted.tierOf(form)).not.toEqual(excepted.tierOf(wrong));
  });

  it("names the word its knownness was read from, so another signal can be read through the same word", () => {
    // A Bonus Word verdict puts `bus` at -3.0, so `buss` is now the better-known stem.
    const verdict = makeTestIndex({ prevalence: [["bus", -3.0], ["buss", 0.010], ["cured", 0.5], ["cure", 2.576]] });
    expect(stems.knownStemOf("bussed")).toBe("bus");
    expect(verdict.knownStemOf("bussed")).toBe("buss");
    expect(verdict.knownStemOf("cured")).toBe("cured");
    expect(verdict.knownStemOf("hissed")).toBeNull();
  });
});

describe("a three-letter plural tiers on its base, when the sound agrees (issue #97)", () => {
  const shortPlurals = makeShortPluralIndex();

  it.each([
    ["ups", "up"],
    ["ins", "in"],
  ])("tiers %j as an Answer on %j's knownness, not as a Bonus Word", (form, base) => {
    // The prevalence norms list the lemma and not the plural.
    const tier = shortPlurals.tierOf(form);
    expect(tier.tier).toBe("answer");
    expect(tier.knownness).toBe(shortPlurals.tierOf(base).knownness);
  });

  it("leaves has where it was — absent from the norms, not tiered on ha", () => {
    // `ha` is 1.28, an Answer, and `has` is absent from the real norms too.
    expect(shortPlurals.tierOf("ha").tier).toBe("answer");
    expect(shortPlurals.tierOf("has")).toEqual({ tier: "bonus", knownness: null });
  });

  it.each([
    ["gas", "ga"],
    ["was", "wa"],
    ["yes", "ye"],
  ])("leaves %j its own knownness rather than %j's", (form, base) => {
    expect(shortPlurals.tierOf(form).knownness).not.toBe(
      shortPlurals.tierOf(base).knownness,
    );
  });

  it("leaves bus its own knownness — there is no `bu` to be a plural of", () => {
    expect(shortPlurals.tierOf("bus").knownness).toBe(1.9);
  });

  it("still tiers a de-doubled three-letter word on its base (inn ← in)", () => {
    expect(shortPlurals.tierOf("inn")).toEqual(shortPlurals.tierOf("in"));
  });

  it("still accepts a demoted word wherever it rhymes", () => {
    // No Demotion here: `ups` is on a Shadow Key (ADR-0008), which bars it as a Seed Word and not as an Answer.
    const cups = shortPlurals.pinSeed("cups");
    expect(shortPlurals.adjudicate(cups, "ups").outcome).toBe("answer");
  });
});

describe("absent from the prevalence data defaults to Bonus", () => {
  it("tiers a rhyming word with no prevalence entry as Bonus, knownness null", () => {
    const verdict = index.adjudicate(ate, "sate");
    expect(verdict.outcome).toBe("bonus");
    if (isTiered(verdict)) expect(verdict.knownness).toBeNull();
  });
});

describe("the knownness threshold is configuration, not a constant", () => {
  it("re-tiers a borderline word when the threshold moves", () => {
    // `collate` measures 1.8.
    expect(index.adjudicate(ate, "collate").outcome).toBe("answer");
    const strict = makeTestIndex({ knownnessThreshold: KNOWNNESS_THRESHOLD + 1.0 });
    expect(strict.adjudicate(strict.pinSeed("ate"), "collate").outcome).toBe("bonus");
  });
});
