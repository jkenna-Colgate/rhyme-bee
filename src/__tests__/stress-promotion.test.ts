import { describe, expect, expectTypeOf, it } from "vitest";
import { applyNormalisation } from "../normalise.ts";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { withStress, type Pronunciation, type RhymeKey, type Vowel } from "../phonology.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";
import { isAccepted } from "../verdict.ts";

function target(entries: [string, Pronunciation[]][] = []) {
  return { pronunciations: new Map(entries) };
}

function familiesOf(index: RhymeIndex): Map<RhymeKey, string[]> {
  const families = new Map<RhymeKey, string[]>();
  for (const [word] of index.wordhoodEntries()) {
    for (const key of index.rhymeKeysOf(word)) {
      families.set(key, [...(families.get(key) ?? []), word]);
    }
  }
  return families;
}

describe("a final unstressed full vowel in a closed syllable", () => {
  it("gains a reading carrying secondary stress, keeping the base reading first", () => {
    const data = target([["module", [["M", "AA1", "JH", "UW0", "L"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("module")).toEqual([
      ["M", "AA1", "JH", "UW0", "L"],
      ["M", "AA1", "JH", "UW2", "L"],
    ]);
  });

  it("promotes the `-ate` of `candidate`, which ADR-0001 already rhymes on", () => {
    // A full EY in a closed final syllable carries stress, whatever digit the data gives it.
    const data = target([["candidate", [["K", "AE1", "N", "D", "AH0", "D", "EY0", "T"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("candidate")).toContainEqual([
      "K", "AE1", "N", "D", "AH0", "D", "EY2", "T",
    ]);
  });

  it("appends variants after every base reading, in the order they arrived", () => {
    // A Seed Word is respelled in its first reading on the pinned Rhyme Key, so a variant must come after the
    // data's own.
    const data = target([
      ["module", [["M", "AA1", "JH", "UW0", "L"], ["M", "AA1", "D", "UW0", "L"]]],
    ]);
    applyNormalisation(data);

    expect(data.pronunciations.get("module")).toEqual([
      ["M", "AA1", "JH", "UW0", "L"],
      ["M", "AA1", "D", "UW0", "L"],
      ["M", "AA1", "JH", "UW2", "L"],
      ["M", "AA1", "D", "UW2", "L"],
    ]);
  });

  it("leaves an already-stressed final vowel alone", () => {
    const data = target([["cool", [["K", "UW1", "L"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("cool")).toEqual([["K", "UW1", "L"]]);
  });
});

describe("a word-final vowel is never promoted", () => {
  // A word-final unstressed vowel is where English reduces. Promoted, it would be a Rhyme Key of one sound,
  // and every `-y` word would share it.

  it("leaves `happy` alone, so it keeps a Rhyme Key of its own", () => {
    const data = target([["happy", [["HH", "AE1", "P", "IY0"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("happy")).toEqual([["HH", "AE1", "P", "IY0"]]);
  });

  it("leaves a word-final vowel of any quality alone", () => {
    const data = target([
      ["arrow", [["AE1", "R", "OW0"]]],
      ["menu", [["M", "EH1", "N", "Y", "UW0"]]],
      ["viceroy", [["V", "AY1", "S", "R", "OY0"]]],
    ]);
    applyNormalisation(data);

    // The "a" of `arrow`, before r and a vowel, is written "eh".
    expect(data.pronunciations.get("arrow")).toEqual([["EH1", "R", "OW0"]]);
    expect(data.pronunciations.get("menu")).toEqual([["M", "EH1", "N", "Y", "UW0"]]);
    expect(data.pronunciations.get("viceroy")).toEqual([["V", "AY1", "S", "R", "OY0"]]);
  });

  it("does not collapse the `-y` words into one shared single-phoneme key", () => {
    const index = makeTestIndex();

    expect(index.rhymeKeysOf("happy")).toEqual(["AE P IY"]);
    expect(index.rhymeKeysOf("smelly")).toEqual(["EH L IY"]);
    expect(index.adjudicate(index.pinSeed("happy"), "smelly")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });

  it("leaves no single-phoneme Rhyme Key in the index but the legitimate `AY` and `ER`", () => {
    // `ER` is `fur`, whose word-final vowel is stressed.
    const single = new Map(
      [...familiesOf(makeTestIndex())].filter(([key]) => !key.includes(" ")),
    );

    expect([...single.keys()].sort()).toEqual(["AY", "ER"]);
    expect(single.get("AY")?.slice().sort()).toEqual(["buy", "eye", "high"]);
    expect(single.get("ER")).toEqual(["fur"]);
  });

  it("keeps every family far below the scale the unconstrained rule reached", () => {
    // Loose, because the fixture is small: the single-phoneme test above is the sharp one.
    const families = familiesOf(makeTestIndex());
    const largest = Math.max(...[...families.values()].map((m) => m.length));
    const lexicon = new Set([...families.values()].flat()).size;

    expect(largest / lexicon).toBeLessThan(0.25);
  });

  it("keeps the legitimate one-phoneme key `AY` shared by `high`, `buy` and `eye`", () => {
    const index = makeTestIndex();

    expect(index.rhymeKeysOf("high")).toEqual(["AY"]);
    expect(index.rhymeKeysOf("buy")).toEqual(["AY"]);
    expect(index.rhymeKeysOf("eye")).toEqual(["AY"]);
    expect(isAccepted(index.adjudicate(index.pinSeed("high"), "buy"))).toBe(true);
    expect(isAccepted(index.adjudicate(index.pinSeed("high"), "eye"))).toBe(true);
  });
});

describe("a reducible vowel is never promoted", () => {
  // Promoted, the schwa of `chocolate` would make it a Rhyme for `hut` (ADR-0001).

  it("leaves the schwa of `chocolate` alone", () => {
    const data = target([["chocolate", [["CH", "AA1", "K", "L", "AH0", "T"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("chocolate")).toEqual([
      ["CH", "AA1", "K", "L", "AH0", "T"],
    ]);
  });

  it("still refuses `chocolate` for `ate`", () => {
    const index = makeTestIndex();

    expect(index.adjudicate(index.pinSeed("ate"), "chocolate")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });

  it("leaves the reduced `IH` and `ER` alone", () => {
    // `ER0` is the r-coloured schwa.
    const data = target([
      ["bratwurst", [["B", "R", "AE1", "T", "W", "ER0", "S", "T"]]],
      ["accurate", [["AE1", "K", "Y", "ER0", "AH0", "T"]]],
      ["forfeit", [["F", "AO1", "R", "F", "IH0", "T"]]],
    ]);
    applyNormalisation(data);

    expect(data.pronunciations.get("bratwurst")).toEqual([
      ["B", "R", "AE1", "T", "W", "ER0", "S", "T"],
    ]);
    expect(data.pronunciations.get("accurate")).toEqual([
      ["AE1", "K", "Y", "ER0", "AH0", "T"],
    ]);
    // The weak-vowel merge writes its "ih" as "uh".
    expect(data.pronunciations.get("forfeit")).toEqual([
      ["F", "AO1", "R", "F", "AH0", "T"],
    ]);
  });
});

describe("a lone inflectional coda does not close a syllable", () => {
  // After a vowel the regular `-s` is said Z and the regular `-ed` D, so the rule takes a lone one for an
  // ending. Where it is not (`thyroid`, `victimize`), the supplement gives the stressed reading (#353).

  it("does not let `arrows` rhyme with `nose`", () => {
    const data = target([["arrows", [["AE1", "R", "OW0", "Z"]]]]);
    applyNormalisation(data);

    // The "a" of `arrows`, before r and a vowel, is written "eh".
    expect(data.pronunciations.get("arrows")).toEqual([["EH1", "R", "OW0", "Z"]]);
  });

  it("does not let `cities` rhyme with `bees`, nor `married` with `deed`", () => {
    const data = target([
      ["cities", [["S", "IH1", "T", "IY0", "Z"]]],
      ["married", [["M", "EH1", "R", "IY0", "D"]]],
    ]);
    applyNormalisation(data);

    // The t of `cities` is the tap, written D.
    expect(data.pronunciations.get("cities")).toEqual([["S", "IH1", "D", "IY0", "Z"]]);
    expect(data.pronunciations.get("married")).toEqual([["M", "EH1", "R", "IY0", "D"]]);
  });

  it("still promotes a coda of more than one consonant", () => {
    // The L of `modules` belongs to the stem, so the syllable is closed before the ending.
    const data = target([["modules", [["M", "AA1", "JH", "UW0", "L", "Z"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("modules")).toContainEqual([
      "M", "AA1", "JH", "UW2", "L", "Z",
    ]);
  });

  it("does not score `arrows` for `nose` end to end", () => {
    const index = makeTestIndex();

    // Its last syllable is `nose`'s rime unstressed, which makes it a Weak Rhyme (ADR-0020).
    expect(index.adjudicate(index.pinSeed("nose"), "arrows")).toMatchObject({ outcome: "weak" });
  });
});

describe("a normalised index adjudicates against the Seed Word `cool`", () => {
  const index = makeTestIndex();
  const cool = index.pinSeed("cool", "UW L");

  it("accepts `module`, whose final syllable carries real secondary stress", () => {
    expect(index.adjudicate(cool, "module").outcome).toBe("answer");
  });

  it("keeps the data's own reading of `module` alongside the promoted one", () => {
    expect(index.rhymeKeysOf("module")).toEqual(["AA JH UW L", "UW L"]);
  });

  it("puts `module` in the `cool` Puzzle", () => {
    const puzzle = index.buildPuzzle(cool);
    const members = [...puzzle.answers, ...puzzle.bonusWords].map((e) => e.word);

    expect(members).toContain("module");
  });

  it("still accepts `pool`, whose final vowel was stressed all along", () => {
    expect(index.adjudicate(cool, "pool").outcome).toBe("answer");
  });
});

describe("withStress", () => {
  it("rewrites a vowel's stress digit and keeps its sound", () => {
    expect(withStress("UW0", 2)).toBe("UW2");
  });

  it("takes only a vowel, which has a stress to rewrite", () => {
    expectTypeOf(withStress).parameter(0).toEqualTypeOf<Vowel>();
    // @ts-expect-error a consonant has no stress digit
    expectTypeOf(withStress).toBeCallableWith("T", 2);
  });
});
