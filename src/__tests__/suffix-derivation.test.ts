import { describe, expect, it } from "vitest";
import { AFFIX_RULES, SUFFIXES } from "../affixes.ts";
import { applyCoverage } from "../coverage.ts";
import { isVowel, rhymeKeyOf, stressOf, type Pronunciation } from "../phonology.ts";
import { makeTestIndex } from "../__fixtures__/index.ts";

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

function derived(
  word: string,
  stem: string,
  stemReading: Pronunciation,
  extraWords: string[] = [],
): Pronunciation | undefined {
  const data = target({
    pronunciations: [[stem, [stemReading]]],
    words: [stem, word, ...extraWords],
    prevalence: [[word, 2.0]],
  });
  applyCoverage(data);
  return data.pronunciations.get(word)?.[0];
}

const ABOLISH: Pronunciation = ["AH0", "B", "AA1", "L", "IH0", "SH"];
const ZESTFUL: Pronunciation = ["Z", "EH1", "S", "T", "F", "AH0", "L"];
const YOUTHFUL: Pronunciation = ["Y", "UW1", "TH", "F", "AH0", "L"];

describe("a stress-neutral suffix composes onto the stem's reading", () => {
  it("appends the suffix's phonemes to the stem's reading", () => {
    expect(derived("abolisher", "abolish", ABOLISH)).toEqual([...ABOLISH, "ER0"]);
  });

  it("runs the Rhyme Key through the suffix, unlike a prefix", () => {
    // A suffix's sounds are inside the Rhyme Key and a prefix's are not, so `abolisher` rhymes with `polisher`
    // and not with `abolish`.
    const reading = derived("abolisher", "abolish", ABOLISH)!;
    expect(rhymeKeyOf(reading)).toBe("AA L IH SH ER");
    expect(rhymeKeyOf(reading)).toBe(`${rhymeKeyOf(ABOLISH)} ER`);
  });

  it("infers no stress — the stem still carries the word's stressed vowel", () => {
    const reading = derived("youthfulness", "youthful", YOUTHFUL)!;
    const suffix = reading.slice(YOUTHFUL.length);
    expect(suffix.every((phoneme) => stressOf(phoneme) !== 1)).toBe(true);
    expect(suffix.every((phoneme) => stressOf(phoneme) !== 2)).toBe(true);
  });

  it("carries a stem's several pronunciations through to several derived ones", () => {
    const data = target({
      pronunciations: [["read", [["R", "IY1", "D"], ["R", "EH1", "D"]]]],
      words: ["read", "reader"],
      prevalence: [["reader", 2.4]],
    });
    applyCoverage(data);

    expect((data.pronunciations.get("reader") ?? []).map((r) => rhymeKeyOf(r))).toEqual([
      "IY D ER",
      "EH D ER",
    ]);
  });
});

describe("a suffix declines a stem whose readings are two different words", () => {
  const ARTICULATE_VERB: Pronunciation =
    ["AA0", "R", "T", "IH1", "K", "Y", "AH0", "L", "EY2", "T"];
  const ARTICULATE_ADJ: Pronunciation =
    ["AA0", "R", "T", "IH1", "K", "Y", "AH0", "L", "AH0", "T"];

  it("refuses a stem whose readings disagree about where the stress falls", () => {
    // The verb `articulate` ends in EY2 T and the adjective in a schwa. `-ly` attaches to the adjective, and
    // deriving on both would make `articulately` rhyme with `lately`.
    const data = target({
      pronunciations: [["articulate", [ARTICULATE_VERB, ARTICULATE_ADJ]]],
      words: ["articulate", "articulately"],
      prevalence: [["articulately", 1.6]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("articulately")).toBe(false);
  });

  it("still composes on a stem that is one word said two ways", () => {
    // `arid` is one word with either first vowel, and the stress does not move.
    const data = target({
      pronunciations: [["arid", [["AE1", "R", "AH0", "D"], ["EH1", "R", "AH0", "D"]]]],
      words: ["arid", "aridly"],
      prevalence: [["aridly", 1.2]],
    });
    applyCoverage(data);

    expect((data.pronunciations.get("aridly") ?? []).map((r) => rhymeKeyOf(r))).toEqual([
      "AE R AH D L IY",
      "EH R AH D L IY",
    ]);
  });

  it("lets a prefix compose on a stem a suffix would decline", () => {
    // A prefix's sounds are outside the Rhyme Key, so both derived readings keep a key the stem has.
    const data = target({
      pronunciations: [["articulate", [ARTICULATE_VERB, ARTICULATE_ADJ]]],
      words: ["articulate", "rearticulate"],
      prevalence: [["rearticulate", 1.1]],
    });
    applyCoverage(data);

    expect(data.pronunciations.get("rearticulate")).toHaveLength(2);
  });
});

describe("degemination collapses a doubled consonant at the seam", () => {
  it("gives `zestfully` a single L before the `-ly` vowel", () => {
    // `zestful` ends in L and `-ly` starts with one, and the two are said as one.
    const reading = derived("zestfully", "zestful", ZESTFUL)!;
    expect(reading).toEqual(["Z", "EH1", "S", "T", "F", "AH0", "L", "IY0"]);
    expect(reading.filter((phoneme) => phoneme === "L")).toHaveLength(1);
  });

  it("does not double the N of `-ness` on a stem that ends in one", () => {
    const stern: Pronunciation = ["S", "T", "ER1", "N"];
    expect(derived("sternness", "stern", stern)).toEqual(["S", "T", "ER1", "N", "AH0", "S"]);
  });

  it("leaves an undoubled seam alone", () => {
    expect(derived("youthfulness", "youthful", YOUTHFUL)).toEqual([
      ...YOUTHFUL,
      "N",
      "AH0",
      "S",
    ]);
  });

  it("keeps two identical unstressed vowels, which are two syllables", () => {
    const murder: Pronunciation = ["M", "ER1", "D", "ER0"];
    expect(derived("murderer", "murder", murder)).toEqual([...murder, "ER0"]);
  });
});

describe("orthographic stem candidates are tried in a fixed order", () => {
  it("prefers the bare stem before a consonant-initial suffix", () => {
    // English keeps a silent `e` before `-ly`/`-ness` (`lately`, `politeness`),
    // so `madly` is `mad` + `-ly` and never `made` + `-ly`.
    const data = target({
      pronunciations: [["mad", [["M", "AE1", "D"]]], ["made", [["M", "EY1", "D"]]]],
      words: ["mad", "made", "madly"],
      prevalence: [["madly", 2.0]],
    });
    applyCoverage(data);

    expect(data.pronunciations.get("madly")).toEqual([["M", "AE1", "D", "L", "IY0"]]);
  });

  it("restores a silent `e` before a vowel-initial suffix", () => {
    // English drops the silent `e` before `-er`/`-ing`/`-est` (`hoping`), so
    // `user` is `use` + `-er` even though `us` is also a word.
    const data = target({
      pronunciations: [["us", [["AH1", "S"]]], ["use", [["Y", "UW1", "Z"]]]],
      words: ["us", "use", "user"],
      prevalence: [["user", 2.3]],
    });
    applyCoverage(data);

    expect(data.pronunciations.get("user")).toEqual([["Y", "UW1", "Z", "ER0"]]);
  });

  it("undoubles a doubled final consonant", () => {
    expect(derived("biggest", "big", ["B", "IH1", "G"])).toEqual([
      "B",
      "IH1",
      "G",
      "AH0",
      "S",
      "T",
    ]);
  });

  it("restores a terminal `i` to `y`", () => {
    expect(derived("happiness", "happy", ["HH", "AE1", "P", "IY0"])).toEqual([
      "HH",
      "AE1",
      "P",
      "IY0",
      "N",
      "AH0",
      "S",
    ]);
  });

  it("finds no stem when no candidate spelling is a known, read word", () => {
    const data = target({
      pronunciations: [["float", [["F", "L", "OW1", "T"]]]],
      words: ["float", "flotsamly"],
      prevalence: [["flotsamly", 2.0]],
    });
    applyCoverage(data);

    expect(data.pronunciations.has("flotsamly")).toBe(false);
  });
});

describe("the longest matching affix wins", () => {
  it("reads `unhappiness` as `unhappy` + `-ness`, not `un-` + `happiness`", () => {
    const data = target({
      pronunciations: [
        ["unhappy", [["AH0", "N", "HH", "AE1", "P", "IY0"]]],
        ["happiness", [["HH", "AE1", "P", "IY0", "N", "AH0", "S"]]],
      ],
      words: ["unhappy", "happiness", "unhappiness"],
      prevalence: [["unhappiness", 2.1]],
    });
    const report = applyCoverage(data);

    expect(report).toEqual([
      { word: "unhappiness", stem: "unhappy", rule: "suffix:ness" },
    ]);
    expect(data.pronunciations.get("unhappiness")).toEqual([
      ["AH0", "N", "HH", "AE1", "P", "IY0", "N", "AH0", "S"],
    ]);
  });

  it("orders every affix rule by descending spelling length", () => {
    const lengths = AFFIX_RULES.map((rule) => rule.name.split(":")[1]!.length);
    expect(lengths).toEqual([...lengths].sort((a, b) => b - a));
  });
});

describe("the suffix inventory is configuration, not code", () => {
  it("gives no configured suffix a stressed vowel", () => {
    // A stressed suffix vowel would become the word's last stressed one, and the Rhyme Key would start there.
    for (const { spelling, phonemes } of SUFFIXES) {
      const stressed = phonemes.filter((p) => isVowel(p) && stressOf(p) !== 0);
      expect(stressed, `suffix:${spelling}`).toEqual([]);
    }
  });

  it("names each rule after the suffix it configures", () => {
    const names = AFFIX_RULES.map((rule) => rule.name);
    for (const { spelling } of SUFFIXES) {
      expect(names).toContain(`suffix:${spelling}`);
    }
  });
});

describe("a derived index adjudicates the words the issue names", () => {
  const index = makeTestIndex();

  it("accepts `abolisher` for a Seed Word on `AA L IH SH ER`", () => {
    expect(index.adjudicate(index.pinSeed("polisher"), "abolisher").outcome).toBe("answer");
  });

  it("accepts `youthfulness` for a Seed Word on `UW TH F AH L N AH S`", () => {
    expect(index.adjudicate(index.pinSeed("truthfulness"), "youthfulness").outcome).toBe(
      "answer",
    );
  });

  it("accepts `zestfully` for a Seed Word on `EH S T F AH L IY`", () => {
    expect(index.adjudicate(index.pinSeed("restfully"), "zestfully").outcome).toBe("answer");
  });

  it("accepts `abashedly` for a Seed Word on `AE SH AH D L IY`", () => {
    // `unabashedly` has CMUdict's own reading here, so this checks the derived one against the dictionary.
    expect(index.adjudicate(index.pinSeed("unabashedly"), "abashedly").outcome).toBe("answer");
  });

  it("gives `abashedly` the syllabic `-ed` the dictionary gives it", () => {
    // The "ih" of the `-ed` is read as "uh" in a Rhyme Key.
    expect(index.rhymeKeysOf("abashedly")).toEqual(["AE SH AH D L IY"]);
  });

  it("does not let `cussedly` rhyme with `justly`", () => {
    // Derived from `cussed` (K AH1 S T), it would land on `justly`'s key, `AH S T L IY`.
    expect(index.rhymeKeysOf("cussedly")).toEqual(["AH S AH D L IY"]);
    expect(index.adjudicate(index.pinSeed("justly"), "cussedly")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });

  it("accepts `yodeler`, tiered a Bonus Word by the ordinary threshold", () => {
    expect(index.adjudicate(index.pinSeed("yodeller"), "yodeler").outcome).toBe("bonus");
  });

  it("degeminates through the whole build, so `zestfully` has one L", () => {
    expect(index.rhymeKeysOf("zestfully")).toEqual(["EH S T F AH L IY"]);
  });

  it("respells a derived word with the Seed Word's rhyming tail", () => {
    const seed = index.pinSeed("restfully");
    const tail = index.buildPuzzle(seed).seedRespelling.slice(1).toLowerCase();
    const verdict = index.adjudicate(seed, "zestfully");

    expect(verdict).toMatchObject({ outcome: "answer" });
    if (verdict.outcome === "answer") {
      expect(verdict.respelling.toLowerCase()).toContain(tail);
    }
  });
});

describe("a participle base belongs only to the `-ed` suffix variants", () => {
  // The `-ed` of an adverb is a syllable (`abashedly`) where the participle's is not (`abashed`).
  const index = makeTestIndex({
    pronunciations: [["absentminded", [["AE2", "B", "S", "AH0", "N", "T", "M", "AY1", "N", "D", "AH0", "D"]]]],
    words: ["absentminded", "absentmindedly"],
    // Derivation reads only words the prevalence norms hold.
    prevalence: [["absentmindedly", 1.8]],
  });

  it("leaves a word underived rather than reading it from the participle", () => {
    expect(index.rhymeKeysOf("absentminded")).not.toEqual([]);
    expect(index.rhymeKeysOf("absentmindedly")).toEqual([]);
  });

  it("still derives an ordinary `-ly` word whose base is not a participle", () => {
    expect(index.rhymeKeysOf("zestfully")).toEqual(["EH S T F AH L IY"]);
  });
});
