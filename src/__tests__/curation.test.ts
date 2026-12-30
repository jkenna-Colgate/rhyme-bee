import { describe, expect, it } from "vitest";
import { buildSlice } from "../__fixtures__/build.ts";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { makeShortPluralIndex } from "../__fixtures__/shortPlurals.ts";
import { curate, DEFAULT_PLAYABLE_BAND, playableSeeds } from "../curation.ts";
import type { Pronunciation } from "../phonology.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "../scoring.ts";
import { score, startSession } from "../session.ts";

const index = makeTestIndex();

describe("families are keyed by Rhyme Key, not spelling", () => {
  const report = curate(index, { sizeBand: { min: 1, max: 100 } });

  it("collapses every word sharing a Rhyme Key into one family", () => {
    const keys = report.families.map((f) => f.rhymeKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("counts a family's Answers", () => {
    const family = report.families.find((f) => f.rhymeKey === "EY T");
    // late, eight, collate, impregnate, adjudicate, defenestrate, gate.
    expect(family?.answerCount).toBe(7);
  });

  it("emits a histogram of answer-count -> number of families", () => {
    const total = [...report.histogram.values()].reduce((a, b) => a + b, 0);
    expect(total).toBe(report.families.length);
  });

  it("flags a representative that has more than one pronunciation", () => {
    // `read` (IY D and EH D) is the only word on IY D, so it represents it; `bed` represents EH D.
    expect(report.families.find((f) => f.rhymeKey === "IY D")?.multiplePronunciations).toBe(true);
    expect(report.families.find((f) => f.rhymeKey === "EH D")?.multiplePronunciations).toBe(false);
  });
});

describe("the size band and exclusions", () => {
  it("drops families outside the band with a reason", () => {
    const report = curate(index, { sizeBand: { min: 3, max: 5 } });
    const above = report.dropped.find((d) => d.rhymeKey === "EY T");
    expect(above?.reason).toBe("above-band");
    expect(report.candidates).not.toContainEqual(
      expect.objectContaining({ rhymeKey: "EY T" }),
    );
  });

  it("excludes an accent-unstable Rhyme Key (ate splits US/UK, ADR-0002)", () => {
    const report = curate(index, {
      sizeBand: { min: 1, max: 100 },
      accentUnstable: new Set(["EY T"]),
    });
    expect(report.dropped.find((d) => d.rhymeKey === "EY T")?.reason).toBe("accent-unstable");
  });

  it("blocks a Seed Word with a note that survives the report", () => {
    const report = curate(index, {
      sizeBand: { min: 1, max: 100 },
      blocked: new Map([["bed", "reserved for the tutorial family"]]),
    });
    const dropped = report.dropped.find((d) => d.representative === "bed");
    expect(dropped?.reason).toBe("blocked");
    expect(dropped?.note).toBe("reserved for the tutorial family");
  });
});

describe("Shadow Keys are dropped from the candidate pool (ADR-0008)", () => {
  const report = curate(makeShadowIndex(), { sizeBand: { min: 1, max: 100 } });

  it("drops a key whose every member is a derived form, with reason shadow-key", () => {
    const dropped = report.dropped.find((d) => d.rhymeKey === "AW N Z");
    expect(dropped?.reason).toBe("shadow-key");
    expect(report.candidates).not.toContainEqual(
      expect.objectContaining({ rhymeKey: "AW N Z" }),
    );
  });

  it("keeps a key that holds native words even when it also holds derived ones", () => {
    // `find`, `mind` and `blind` are native; `combined` is derived from `combine`.
    const family = report.candidates.find((f) => f.rhymeKey === "AY N D");
    expect(family).toBeDefined();
    expect(family?.nativeCount).toBe(3);
  });

  it("reports a shadow key's native content as zero", () => {
    const shadow = report.families.find((f) => f.rhymeKey === "AW N Z");
    expect(shadow?.nativeCount).toBe(0);
  });
});

function makeShadowIndex(): RhymeIndex {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const pronunciations = new Map<string, Pronunciation[]>([
    ["crowns", p("K", "R", "AW1", "N", "Z")],
    ["frowns", p("F", "R", "AW1", "N", "Z")],
    ["gowns", p("G", "AW1", "N", "Z")],
    ["find", p("F", "AY1", "N", "D")],
    ["mind", p("M", "AY1", "N", "D")],
    ["blind", p("B", "L", "AY1", "N", "D")],
    ["combined", p("K", "AH0", "M", "B", "AY1", "N", "D")],
  ]);
  return buildSlice({
    pronunciations,
    words: [
      "crowns", "frowns", "gowns", "find", "mind", "blind", "combined",
      // The bases, for the derivation detector to find. They have no reading, so they join no family.
      "crown", "frown", "gown", "combine",
    ],
    prevalence: new Map([
      ["crowns", 2.0], ["frowns", 2.0], ["gowns", 2.0],
      ["find", 2.0], ["mind", 2.0], ["blind", 2.0], ["combined", 2.0],
    ]),
  }, 0).index;
}

describe("a key whose only native member is a three-letter plural (issue #97)", () => {
  const shortPlurals = makeShortPluralIndex();
  const report = curate(shortPlurals, { sizeBand: { min: 1, max: 100 } });
  const family = (key: string) => report.families.find((f) => f.rhymeKey === key);

  it.each([
    ["AH P S", "ups"],
    ["IH N Z", "ins"],
    ["EH L Z", "els"],
  ])("reports %j as a Shadow Key, now %j reaches its lemma", (key, plural) => {
    expect(shortPlurals.rhymeKeysOf(plural)).toContain(key);
    expect(family(key)?.nativeCount).toBe(0);
    expect(report.dropped.find((d) => d.rhymeKey === key)?.reason).toBe("shadow-key");
    expect(report.candidates).not.toContainEqual(expect.objectContaining({ rhymeKey: key }));
  });

  it.each([
    ["AE Z", "has"],
    ["AE S", "gas"],
  ])("keeps %j a candidate — %j is native, because its vowel disagrees", (key, native) => {
    expect(shortPlurals.rhymeKeysOf(native)).toContain(key);
    expect(family(key)?.nativeCount).toBe(3);
    expect(report.candidates).toContainEqual(expect.objectContaining({ rhymeKey: key }));
  });

  it.each([
    ["AA Z", "was"],
    ["EH S", "yes"],
  ])("keeps %j a candidate though the rule misreads %j as an inflection", (key, missed) => {
    // The known misses: CMUdict makes `was` `wa` + Z and `yes` `ye` + S. Each family keeps native words, so
    // neither miss costs a Seed Word.
    expect(shortPlurals.rhymeKeysOf(missed)).toContain(key);
    expect(family(key)?.nativeCount).toBe(2);
    expect(report.candidates).toContainEqual(expect.objectContaining({ rhymeKey: key }));
  });

  it("leaves a family with no short plural in it untouched", () => {
    // `bus` has no base to be a plural of; `plus` and `thus` are longer than the three letters the
    // rule reads.
    expect(family("AH S")?.nativeCount).toBe(3);
  });
});

describe("playableSeeds: the shared in-band Seed pool", () => {
  it("returns only families whose Answer count lands inside the band", () => {
    const band = { min: 1, max: 100 };
    const pool = playableSeeds(index, band);
    expect(pool.length).toBeGreaterThan(0);
    for (const family of pool) {
      expect(family.answerCount).toBeGreaterThanOrEqual(band.min);
      expect(family.answerCount).toBeLessThanOrEqual(band.max);
    }
  });

  it("returns exactly curation's surviving candidates for the same band", () => {
    const band = { min: 1, max: 100 };
    expect(playableSeeds(index, band)).toEqual(curate(index, { sizeBand: band }).candidates);
  });

  it("honours the band bounds — a tighter band excludes out-of-band Rhyme Keys", () => {
    expect(playableSeeds(index, { min: 1, max: 100 }).map((f) => f.rhymeKey)).toContain("EY T");
    expect(playableSeeds(index, { min: 3, max: 5 }).map((f) => f.rhymeKey)).not.toContain("EY T");
  });

  it("is deterministic and sorted by Rhyme Key", () => {
    const band = { min: 1, max: 100 };
    const first = playableSeeds(index, band);
    const second = playableSeeds(index, band);
    expect(first).toEqual(second);
    const keys = first.map((f) => f.rhymeKey);
    expect(keys).toEqual([...keys].sort((a, b) => a.localeCompare(b)));
  });

  it("defaults to DEFAULT_PLAYABLE_BAND when no band is passed", () => {
    expect(playableSeeds(index)).toEqual(playableSeeds(index, DEFAULT_PLAYABLE_BAND));
  });
});

describe("Difficulty of a candidate Seed Word (ADR-0007)", () => {
  it("computes the real EY T family's Difficulty from the shared scoreEntry", () => {
    // adjudicate 10, collate 7, eight 5, gate 4, impregnate 10, late 4, and `defenestrate` 12 + 2, the only
    // one rare at 1.55 (the default line, 1.278, is below all seven).
    const scoring: ScoringConfig = { ...DEFAULT_SCORING_CONFIG, rareKnownnessCutoff: 1.55 };
    const report = curate(index, { sizeBand: { min: 1, max: 100 }, scoring });
    const family = report.candidates.find((f) => f.rhymeKey === "EY T");
    expect(family?.difficulty).toBeCloseTo(14 / 54, 10);
  });

  it("is exactly rareMass / maxScore, and 1 − Difficulty is the common-only ceiling", () => {
    // `og` is the Seed Word. The Answers score quag 4, shabog 6, vroog 5 + 2 and yog 3 + 2, the last two being
    // below the default rare line of 1.278.
    const synthetic = makeSyntheticIndex();
    const report = curate(synthetic, { sizeBand: { min: 1, max: 100 } });
    const family = report.candidates.find((f) => f.representative === "og");
    expect(family?.difficulty).toBe(12 / 22);

    const context = startSession(synthetic, "og", DEFAULT_SCORING_CONFIG);
    const commonOnly = { foundAnswers: ["quag", "shabog"], foundBonus: [], ended: false };
    expect(score(context, commonOnly) / context.maxScore).toBeCloseTo(1 - family!.difficulty, 10);
  });
});

/** The spellings and knownness are chosen for the sum. All five share `AA G`: the build merges the AO. */
function makeSyntheticIndex(): RhymeIndex {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const pronunciations = new Map<string, Pronunciation[]>([
    ["og", p("AO1", "G")],
    ["quag", p("K", "W", "AO1", "G")],
    ["shabog", p("SH", "AO1", "G")],
    ["vroog", p("V", "R", "AO1", "G")],
    ["yog", p("Y", "AO1", "G")],
  ]);
  // At a threshold of 0 every word is an Answer, so `vroog` and `yog` are rare Answers and not Bonus Words.
  return buildSlice({
    pronunciations,
    words: ["og", "quag", "shabog", "vroog", "yog"],
    prevalence: new Map([
      ["og", 2.0],
      ["quag", 2.0],
      ["shabog", 2.0],
      ["vroog", 0.2],
      ["yog", 0.1],
    ]),
  }, 0).index;
}

function makeRepresentativeIndex(): RhymeIndex {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const pronunciations = new Map<string, Pronunciation[]>([
    ["ln", p("L", "EY1", "N")],
    ["regain", p("R", "IY0", "G", "EY1", "N")],
    ["gain", p("G", "EY1", "N")],
    ["lane", p("L", "EY1", "N")],
    ["drain", p("D", "R", "EY1", "N")],
  ]);
  return buildSlice({
    pronunciations: new Map([...pronunciations, ["gaining", p("G", "EY1", "N", "IH0", "NG")]]),
    words: ["ln", "regain", "gain", "lane", "drain", "gaining"],
    prevalence: new Map([
      ["ln", 1.0],
      ["regain", 3.0],
      ["gain", 2.0],
      ["lane", 1.5],
      ["drain", 1.4],
    ]),
  }, 0).index;
}

describe("the representative is the best-known native word", () => {
  const index = makeRepresentativeIndex();
  const family = curate(index, { sizeBand: { min: 1, max: 100 } }).families.find(
    (f) => f.rhymeKey === "EY N",
  );

  it("picks the best-known native word, not the shortest", () => {
    // `ln` has wordhood and is the shortest.
    expect(family?.representative).toBe("gain");
  });

  it("prefers a native word to a better-known derived one", () => {
    expect(index.familyOf("EY N").members.map((m) => m.word)).toContain("regain");
    expect(family?.representative).not.toBe("regain");
  });
});

describe("the representative carries the main stress on its Rhyme Key", () => {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const stressIndex = buildSlice({
    pronunciations: new Map([
      ["makeup", p("M", "EY1", "K", "AH2", "P")],
      ["cup", p("K", "AH1", "P")],
      ["pup", p("P", "AH1", "P")],
      ["take", p("T", "EY1", "K")],
      ["taking", p("T", "EY1", "K", "IH0", "NG")],
      ["breathtaking", p("B", "R", "EH1", "TH", "T", "EY2", "K", "IH0", "NG")],
    ]),
    words: ["makeup", "cup", "pup", "take", "taking", "breathtaking"],
    prevalence: new Map([
      ["makeup", 2.5], ["cup", 2.0], ["pup", 1.5],
      ["take", 2.5], ["taking", 2.5], ["breathtaking", 2.0],
    ]),
  }, 0).index;
  const families = curate(stressIndex, { sizeBand: { min: 0, max: 100 } }).families;
  const representativeOf = (key: string) => families.find((f) => f.rhymeKey === key)?.representative;

  it("prefers a main-stress word to a better-known one on a secondary stress", () => {
    expect(representativeOf("AH P")).toBe("cup");
  });

  it("still ranks native ahead of it, so an inflection never wins on stress", () => {
    // `taking` has the main stress on `EY K AH NG`, but is an inflection of `take`.
    expect(representativeOf("EY K AH NG")).toBe("breathtaking");
  });
});

describe("a Seed Word is on its Rhyme Key by a reading a source gave (issue #378)", () => {
  const p = (...phonemes: string[]): Pronunciation[] => [phonemes];
  const glideIndex = buildSlice({
    pronunciations: new Map([
      ["power", p("P", "AW1", "ER0")],
      ["sour", p("S", "AW1", "R")],
      ["wired", p("W", "AY1", "ER0", "D")],
      ["wall", p("W", "AO1", "L")],
      ["withdrawal", p("W", "IH0", "TH", "D", "R", "AO1", "AH0", "L")],
    ]),
    words: ["power", "sour", "wired", "wall", "withdrawal"],
    prevalence: new Map([["power", 2.5], ["sour", 2.0], ["wired", 2.0], ["wall", 2.5], ["withdrawal", 2.0]]),
  }, 0).index;
  const report = curate(glideIndex, { sizeBand: { min: 0, max: 100 } });
  const seedWordOn = (key: string) => report.candidates.find((f) => f.rhymeKey === key)?.representative;

  it("passes over a better-known word whose reading on the key was appended", () => {
    expect(glideIndex.rhymeKeysOf("power")).toEqual(["AW ER", "AW R"]);
    expect(seedWordOn("AW R")).toBe("sour");
    expect(seedWordOn("AW ER")).toBe("power");
  });

  it("leaves the family out when every word reaches the key that way", () => {
    expect(seedWordOn("AY ER D")).toBe("wired");
    expect(seedWordOn("AY R D")).toBeUndefined();
    expect(report.dropped).toContainEqual({ rhymeKey: "AY R D", representative: "wired", reason: "appended-only" });
  });

  it("keeps a word read on the Schwa Twin of the key the family is named for", () => {
    expect(glideIndex.rhymeKeysOf("wall")).toEqual(["AA L"]);
    expect(seedWordOn("AA AH L")).toBe("wall");
  });
});
