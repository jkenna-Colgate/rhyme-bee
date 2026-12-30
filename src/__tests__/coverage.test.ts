import { describe, expect, it } from "vitest";
import { applyCoverage, derivationTargets } from "../coverage.ts";
import { applySupplement } from "../supplement.ts";
import { rhymeKeyOf, type Pronunciation } from "../phonology.ts";
import { makeTestIndex, supplementOf } from "../__fixtures__/index.ts";

function target(
  overrides: {
    pronunciations?: [string, Pronunciation[]][];
    words?: string[];
    names?: string[];
    prevalence?: [string, number][];
  } = {},
) {
  return {
    pronunciations: new Map(overrides.pronunciations ?? []),
    words: new Set(overrides.words ?? []),
    names: new Set(overrides.names ?? []),
    prevalence: new Map(overrides.prevalence ?? []),
  };
}

const DOCKED: Pronunciation = ["D", "AA1", "K", "T"];

describe("applyCoverage composes a reading from a prefix and a stem", () => {
  it("prepends the prefix's phonemes to the stem's reading", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "undocked"],
      prevalence: [["undocked", 2.0]],
    });
    applyCoverage(data);

    const [reading] = data.pronunciations.get("undocked") ?? [];
    expect(reading).toBeDefined();
    expect(reading?.slice(-DOCKED.length)).toEqual(DOCKED);
    expect(reading?.length).toBeGreaterThan(DOCKED.length);
  });

  it("leaves the Rhyme Key exactly the stem's — a prefix cannot change a verdict", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "undocked"],
      prevalence: [["undocked", 2.0]],
    });
    applyCoverage(data);

    const [reading] = data.pronunciations.get("undocked") ?? [];
    expect(rhymeKeyOf(reading!)).toBe(rhymeKeyOf(DOCKED));
  });

  it("gives the prefix no primary stress, so the stem still carries the word", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "undocked"],
      prevalence: [["undocked", 2.0]],
    });
    applyCoverage(data);

    const [reading] = data.pronunciations.get("undocked") ?? [];
    const prefix = reading!.slice(0, reading!.length - DOCKED.length);
    expect(prefix.some((phoneme) => phoneme.endsWith("1"))).toBe(false);
  });

  it("carries a stem's several pronunciations through to several derived ones", () => {
    const data = target({
      pronunciations: [["read", [["R", "IY1", "D"], ["R", "EH1", "D"]]]],
      words: ["read", "misread"],
      prevalence: [["misread", 1.9]],
    });
    applyCoverage(data);

    const readings = data.pronunciations.get("misread") ?? [];
    expect(readings).toHaveLength(2);
    expect(readings.map((r) => rhymeKeyOf(r))).toEqual(["IY D", "EH D"]);
  });
});

describe("the derivation target set", () => {
  it("skips a word that is absent from the prevalence norms", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "undocked"],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("undocked")).toBe(false);
  });

  it("never grants wordhood — a word without it stays underived", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked"],
      prevalence: [["undocked", 2.0]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("undocked")).toBe(false);
    expect(data.words.has("undocked")).toBe(false);
  });

  it("skips a name, however well the prefix fits", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "underhill"],
      names: ["underhill"],
      prevalence: [["underhill", 2.0]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("underhill")).toBe(false);
  });

  it("skips a word that already has a reading, and never overwrites one", () => {
    const upstream: Pronunciation = ["AH0", "N", "D", "AA1", "K", "T"];
    const data = target({
      pronunciations: [["docked", [DOCKED]], ["undocked", [upstream]]],
      words: ["docked", "undocked"],
      prevalence: [["undocked", 2.0]],
    });
    const derived = applyCoverage(data);

    expect(data.pronunciations.get("undocked")).toEqual([upstream]);
    expect(derived.map((d) => d.word)).not.toContain("undocked");
  });

  it("never overwrites a hand-authored supplement reading", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked"],
      prevalence: [["undocked", 2.0]],
    });
    applySupplement(supplementOf({ undocked: "AH2 N D AA1 K T" }), data);
    applyCoverage(data);

    expect(data.pronunciations.get("undocked")).toEqual([
      ["AH2", "N", "D", "AA1", "K", "T"],
    ]);
  });

  it("lists exactly the words a stage could give a reading to", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]], ["talked", [["T", "AO1", "K", "T"]]]],
      words: ["docked", "talked", "undocked", "untalked"],
      prevalence: [["docked", 2.0], ["undocked", 2.0], ["untalked", 0.4]],
    });

    // A target needs a prevalence row, wordhood and no reading. Whether an affix rule reaches it is not asked.
    expect([...derivationTargets(data)]).toEqual(["undocked", "untalked"]);
  });
});

describe("the stem must itself be a known, already-read word", () => {
  it("refuses a stem the wordhood set does not hold", () => {
    const data = target({
      pronunciations: [["floop", [["F", "L", "UW1", "P"]]]],
      words: ["unfloop"],
      prevalence: [["unfloop", 2.0]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("unfloop")).toBe(false);
  });

  it("is a single pass — a derived reading is not itself a stem in the build", () => {
    // `misunderstand` would need `understand`, which has no reading when the pass starts.
    const data = target({
      pronunciations: [["stand", [["S", "T", "AE1", "N", "D"]]]],
      words: ["stand", "understand", "misunderstand"],
      prevalence: [["understand", 2.5], ["misunderstand", 2.2]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("understand")).toBe(true);
    expect(data.pronunciations.has("misunderstand")).toBe(false);
  });
});

describe("the derived-words report", () => {
  it("names every derived word, its stem, and the rule that produced it", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]]],
      words: ["docked", "undocked"],
      prevalence: [["undocked", 2.0]],
    });
    const derived = applyCoverage(data);

    expect(derived).toEqual([
      { word: "undocked", stem: "docked", rule: "prefix:un" },
    ]);
  });

  it("is sorted by word, so a rebuild produces an identical report", () => {
    const data = target({
      pronunciations: [["docked", [DOCKED]], ["read", [["R", "EH1", "D"]]]],
      words: ["docked", "read", "undocked", "misread"],
      prevalence: [["undocked", 2.0], ["misread", 1.9]],
    });
    const derived = applyCoverage(data);

    expect(derived.map((d) => d.word)).toEqual(["misread", "undocked"]);
  });
});

describe("a derived index adjudicates", () => {
  const index = makeTestIndex();
  const docked = index.pinSeed("docked");

  it("accepts `undocked` as an Answer for the Seed Word `docked`", () => {
    expect(index.adjudicate(docked, "undocked").outcome).toBe("answer");
  });

  it("tiers a low-prevalence derived word as a Bonus Word, by the ordinary threshold", () => {
    expect(index.adjudicate(docked, "outwalked").outcome).toBe("bonus");
  });

  it("still rejects a word the wordhood gate does not hold", () => {
    // `unwalked` has a prevalence row and a stem with a reading; only wordhood is missing.
    expect(index.adjudicate(docked, "unwalked")).toMatchObject({
      outcome: "rejected",
      reason: "not-a-known-word",
    });
  });

  it("respells a derived word with the Seed Word's rhyming tail", () => {
    const tail = index.buildPuzzle(docked).seedRespelling.slice(1).toLowerCase();
    const verdict = index.adjudicate(docked, "undocked");

    expect(verdict).toMatchObject({ outcome: "answer" });
    if (verdict.outcome === "answer") {
      expect(verdict.respelling.toLowerCase()).toContain(tail);
    }
  });
});

describe("coverage derivation runs before normalisation", () => {
  it("hands the derived reading to the accent specification, not around it", () => {
    // `walked` is W AO1 K T: the reading is composed with the unmerged vowel, and Normalisation merges it.
    const index = makeTestIndex();

    expect(index.rhymeKeysOf("outwalked")).toEqual(["AA K T"]);
  });

  it("leaves a word whose stem the fixture has no reading for alone", () => {
    // `grates` has wordhood, no reading and no prefix.
    const index = makeTestIndex();
    expect(index.adjudicate(index.pinSeed("plates"), "grates")).toMatchObject({
      outcome: "rejected",
      reason: "not-a-known-word",
    });
  });
});
