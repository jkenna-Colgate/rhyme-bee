/**
 * The committed supplement is the human override layer merged over the pinned
 * upstream inputs at build time (ADR-0009). It both adds missing words and
 * corrects upstream pronunciations, and its entries must survive a rebuild.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applySupplement } from "../supplement.ts";
import { parseCmudict } from "../cmudict.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";
import { makeTestData, makeTestIndex, type TestInputs } from "../__fixtures__/index.ts";
import { isVowelSound, type Pronunciation } from "../phonology.ts";

function target(overrides: {
  pronunciations?: [string, Pronunciation[]][];
  words?: string[];
  names?: string[];
} = {}) {
  return {
    pronunciations: new Map(overrides.pronunciations ?? []),
    words: new Set(overrides.words ?? []),
    names: new Set(overrides.names ?? []),
  };
}

describe("applySupplement", () => {
  it("adds a word absent upstream and grants it wordhood", () => {
    const data = target();
    applySupplement("airburst EH1 R B ER2 S T", data);

    expect(data.pronunciations.get("airburst")).toEqual([
      ["EH1", "R", "B", "ER2", "S", "T"],
    ]);
    expect(data.words.has("airburst")).toBe(true);
  });

  it("overrides an existing pronunciation rather than appending a variant", () => {
    const data = target({
      pronunciations: [["viceroy", [["V", "AY1", "S", "R", "OY0"]]]],
      words: ["viceroy"],
    });
    applySupplement("viceroy V AY1 S R OY2", data);

    expect(data.pronunciations.get("viceroy")).toEqual([
      ["V", "AY1", "S", "R", "OY2"],
    ]);
  });

  it("ignores blank lines and # comment lines", () => {
    const data = target();
    applySupplement("# why: final syllable is really secondary stress\n\nbratwurst B R AE1 T W ER2 S T\n", data);

    expect(data.pronunciations.has("bratwurst")).toBe(true);
    expect(data.words.has("bratwurst")).toBe(true);
    expect(data.pronunciations.has("#")).toBe(false);
  });

  it("does not launder a proper noun into a word — names stay names", () => {
    const data = target({ names: ["hyundai"] });
    applySupplement("hyundai HH Y UH1 N D EY2", data);

    // The pronunciation may be asserted, but wordhood is never granted to a name.
    expect(data.words.has("hyundai")).toBe(false);
  });
});

describe("a supplemented index adjudicates", () => {
  function indexWith(supplement: string): RhymeIndex {
    // Through the composed build, so these are the verdicts a real build
    // produces — the supplement runs after demotions and before coverage, and
    // its readings reach the index via normalisation (ADR-0010).
    return makeTestIndex({ supplement });
  }

  it("accepts an added word, absent upstream, as a Bonus rhyme", () => {
    // `skate` is in neither the fixture wordhood set nor its CMUdict — without
    // the supplement it would be `not-a-known-word`. With a reading it rhymes
    // with `gate` (EY T), and with no prevalence it tiers as a Bonus Word.
    const index = indexWith("skate S K EY1 T");
    const verdict = index.adjudicate(index.pinSeed("gate"), "skate");

    expect(verdict.outcome).toBe("bonus");
  });

  it("overrides a reading rather than appending it — the old reading is gone", () => {
    // The fixture's `tear` reads two ways: T IH1 R (rhymes with `beer`) and
    // T EH1 R (rhymes with `care`). A correction to the single T EH1 R reading
    // must replace both, so `tear` stops rhyming with `beer`.
    const index = indexWith("tear T EH1 R");

    expect(index.adjudicate(index.pinSeed("care"), "tear").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("beer"), "tear")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });
});

describe("the hurricane correction (#96)", () => {
  /**
   * The upstream pair, reproduced. The second reading's `AH1 R` first syllable
   * is a legitimate US variant; only its trailing `Z` is wrong, and that `Z`
   * puts `hurricane` in the plural key `EY N Z`, where it is the lone native
   * member (ADR-0008).
   */
  const UPSTREAM: Pronunciation[] = [
    ["HH", "ER1", "AH0", "K", "EY2", "N"],
    ["HH", "AH1", "R", "AH0", "K", "EY2", "N", "Z"],
  ];

  /** The correction, as `data/supplement.dict` carries it. */
  const CORRECTION = [
    "hurricane HH ER1 AH0 K EY2 N",
    "hurricane(1) HH AH1 R AH0 K EY2 N",
  ].join("\n");

  /** `cane` (EY N) and `planes` (EY N Z) — one key either side of the defect. */
  const upstream: TestInputs = {
    pronunciations: [
      ["hurricane", UPSTREAM],
      ["cane", [["K", "EY1", "N"]]],
      ["planes", [["P", "L", "EY1", "N", "Z"]]],
    ],
    words: ["hurricane", "cane", "planes"],
    prevalence: [["hurricane", 2.4], ["cane", 2.3], ["planes", 2.4]],
  };

  it("serves hurricane as a rhyme for planes, until the supplement corrects it", () => {
    // The defect itself, asserted so the fix cannot be mistaken for a test that
    // was always green: the spurious reading is enough on its own, because a
    // Submission rhymes if *any* of its Rhyme Keys matches (ADR-0001).
    const index = makeTestIndex(upstream);

    expect(index.adjudicate(index.pinSeed("planes"), "hurricane").outcome)
      .not.toBe("rejected");
  });

  it("stops hurricane rhyming with planes, and leaves cane alone", () => {
    const index = makeTestIndex({ ...upstream, supplement: CORRECTION });

    expect(index.adjudicate(index.pinSeed("planes"), "hurricane")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
    expect(index.adjudicate(index.pinSeed("cane"), "hurricane").outcome).toBe("answer");
  });

  it("keeps both readings — it removes the Z, it does not pick a first syllable", () => {
    // The stage on its own: what the supplement did to the readings, before any
    // later stage has had a chance to touch them.
    const data = makeTestData();
    data.pronunciations.set("hurricane", UPSTREAM);
    applySupplement(CORRECTION, data);

    expect(data.pronunciations.get("hurricane")).toEqual([
      ["HH", "ER1", "AH0", "K", "EY2", "N"],
      ["HH", "AH1", "R", "AH0", "K", "EY2", "N"],
    ]);
  });
});

describe("the -os plurals correction (#85)", () => {
  /**
   * Two representative upstream defects, reproduced. `burritos` reaches the
   * `OW S` family (representative word `dose`) only via stress promotion — its
   * bad reading is unstressed, `OW0 S`. `altos`'s bad reading is its *second*
   * upstream reading, and it is already stressed (`OW2 S`), so it reaches
   * `OW S` without any promotion at all — the case the issue's stress-promotion
   * story doesn't cover, and why it is pinned separately from `burritos`.
   */
  const BURRITOS_UPSTREAM: Pronunciation[] = [["B", "ER0", "IY1", "T", "OW0", "S"]];
  const ALTOS_UPSTREAM: Pronunciation[] = [
    ["AE1", "L", "T", "OW0", "Z"],
    ["AO1", "L", "T", "OW2", "S"],
  ];

  /** The correction, as `data/supplement.dict` carries it. */
  const CORRECTION = [
    "burritos B ER0 IY1 T OW0 Z",
    "altos AE1 L T OW0 Z",
    "altos(1) AO1 L T OW2 Z",
  ].join("\n");

  const upstream: TestInputs = {
    pronunciations: [
      ["burritos", BURRITOS_UPSTREAM],
      ["altos", ALTOS_UPSTREAM],
      ["dose", [["D", "OW1", "S"]]],
      ["sucrose", [["S", "UW1", "K", "R", "OW0", "S"]]],
    ],
    words: ["burritos", "altos", "dose", "sucrose"],
    prevalence: [["burritos", 2.2], ["altos", 1.0], ["dose", 2.4], ["sucrose", 1.8]],
  };

  it("serves burritos and altos as rhymes for dose, until the supplement corrects them", () => {
    // The defect itself, asserted so the fix cannot be mistaken for a test that
    // was always green.
    const index = makeTestIndex(upstream);
    const dose = index.pinSeed("dose");

    expect(index.adjudicate(dose, "burritos").outcome).not.toBe("rejected");
    expect(index.adjudicate(dose, "altos").outcome).not.toBe("rejected");
  });

  it("stops burritos and altos rhyming with dose, and leaves sucrose alone", () => {
    const index = makeTestIndex({ ...upstream, supplement: CORRECTION });
    const dose = index.pinSeed("dose");

    expect(index.adjudicate(dose, "burritos")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
    expect(index.adjudicate(dose, "altos")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
    expect(index.adjudicate(dose, "sucrose").outcome).toBe("answer");
  });
});

describe("the -ule family sweep (#71)", () => {
  /**
   * The six Answer-tier words from the 38-word `-ule` sweep, as
   * `data/supplement.dict` carries them. All 38 were absent from CMUdict
   * entirely (not a stress defect, a missing reading), so every Submission
   * below is `not-a-known-word` until the supplement is applied.
   */
  const ADDITIONS = [
    "macromolecule M AE2 K R OW0 M AA1 L AH0 K Y UW2 L",
    "globule G L AA1 B Y UW0 L",
    "pustule P AH1 S CH UW0 L",
    "reticule R EH1 T AH0 K Y UW0 L",
    "glandule G L AE1 N JH UW0 L",
    "ampoule AE1 M P UW2 L",
    // A Bonus-tier word from the same sweep, carried with no prevalence
    // override below — it should rhyme, but never outrank a Bonus verdict.
    "bascule B AE1 S K Y UW0 L",
  ].join("\n");

  const ANSWER_TIER = [
    "macromolecule", "globule", "pustule", "reticule", "glandule", "ampoule",
  ];

  const upstream: TestInputs = {
    words: [...ANSWER_TIER, "bascule"],
    // Above the fixture's KNOWNNESS_THRESHOLD (1.0), so each tiers as an
    // Answer once it has a reading at all. `bascule` is deliberately absent
    // here — it has wordhood but no prevalence, the ordinary Bonus default.
    prevalence: ANSWER_TIER.map((word): [string, number] => [word, 2.0]),
  };

  it("rejects every one of the six as not a known word before the supplement", () => {
    const index = makeTestIndex(upstream);
    const pool = index.pinSeed("pool");

    for (const word of ANSWER_TIER) {
      expect(index.adjudicate(pool, word), word).toMatchObject({
        outcome: "rejected",
        reason: "not-a-known-word",
      });
    }
  });

  it("accepts all six as Answers against a UW L seed, once added", () => {
    const index = makeTestIndex({ ...upstream, supplement: ADDITIONS });
    const pool = index.pinSeed("pool");

    for (const word of ANSWER_TIER) {
      expect(index.adjudicate(pool, word), word).toMatchObject({ outcome: "answer" });
    }
  });

  it("tiers the un-prevalenced bascule as a Bonus Word, not an Answer", () => {
    const index = makeTestIndex({ ...upstream, supplement: ADDITIONS });
    const pool = index.pinSeed("pool");

    expect(index.adjudicate(pool, "bascule")).toMatchObject({ outcome: "bonus" });
  });

  it("leaves the chocolate/ate guardrail alone", () => {
    // The addition touches only the `-ule` words; it must not perturb the
    // guardrail ADR-0001 is built on.
    const index = makeTestIndex({ ...upstream, supplement: ADDITIONS });

    expect(index.adjudicate(index.pinSeed("ate"), "chocolate")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
  });
});

describe("the committed supplement", () => {
  const entries = parseCmudict(
    readFileSync(
      fileURLToPath(new URL("../../data/supplement.dict", import.meta.url)),
      "utf8",
    ).replace(/^#.*$/gm, ""),
  );

  it("carries the hurricane correction, both readings, neither ending in Z", () => {
    const readings = entries.get("hurricane");

    expect(readings).toHaveLength(2);
    for (const reading of readings ?? []) {
      expect(reading.at(-1)).toBe("N");
    }
  });

  it("carries all thirteen -os plural corrections, every reading ending in Z (#85)", () => {
    const OS_PLURALS = [
      "anglos", "altos", "bimbos", "bios", "burritos", "campesinos",
      "centavos", "cheerios", "cruzados", "latinos", "lobos", "narcos", "winos",
    ];

    for (const word of OS_PLURALS) {
      const readings = entries.get(word);
      expect(readings, word).toBeDefined();
      for (const reading of readings ?? []) {
        expect(reading.at(-1), `${word}: ${reading.join(" ")}`).toBe("Z");
      }
    }
  });

  it("keeps anglos and altos to the reading count the fix claims (#85)", () => {
    // `anglos`'s upstream second reading duplicates its first once the S is
    // fixed, so it collapses to one; `altos`'s two readings stay genuinely
    // distinct pronunciations, so both survive — the same shape the hurricane
    // correction above is pinned on (`toHaveLength`, not just the tail phoneme).
    expect(entries.get("anglos")).toHaveLength(1);
    expect(entries.get("altos")).toHaveLength(2);
  });

  it("holds only ARPAbet: a stress digit on every vowel and on no consonant (#240)", () => {
    // A malformed reading can still reach its Rhyme Key by luck, as `effaced`,
    // `absume` and `kumkum` did, so nothing downstream notices it. The Batches
    // now write this file unattended, which is the route a new one arrives by.
    const CONSONANTS = new Set("B CH D DH F G HH JH K L M N NG P R S SH T TH V W Y Z ZH".split(" "));
    const wellFormed = (p: string) =>
      CONSONANTS.has(p) || (/^[A-Z]{2}[012]$/.test(p) && isVowelSound(p.slice(0, 2)));
    const malformed = [...entries].flatMap(([word, readings]) =>
      readings
        .filter((reading) => !reading.every(wellFormed))
        .map((reading) => `${word} ${reading.join(" ")}`),
    );
    expect(malformed).toEqual([]);
  });

  it("keeps the t after n before a weak vowel, where CMUdict also drops it (#299)", () => {
    // CMUdict also holds each of these said without the t ("senner", "twenny"),
    // which made `center` a rhyme for `tenor` and `dentals` one for `kennels`.
    expect(entries.get("center")).toEqual([["S", "EH1", "N", "T", "ER0"]]);
    expect(entries.get("twenty")).toEqual([["T", "W", "EH1", "N", "T", "IY0"]]);
    expect(entries.get("dentals")).toEqual([["D", "EH1", "N", "T", "AH0", "L", "Z"]]);
    expect(entries.get("santa")).toEqual([["S", "AE1", "N", "T", "AH0"]]);
    // `counted` is dropped two ways upstream, "COWN-id" and "COWN-uhd".
    expect(entries.get("counted")).toEqual([["K", "AW1", "N", "T", "IH0", "D"]]);
  });

  it("leaves the t dropped after n before s, and in a cluster, to CMUdict (#299)", () => {
    // `cents` and `sense` are one sound; `facts` said "fax" was not ruled on.
    expect(entries.get("cents")).toBeUndefined();
    expect(entries.get("facts")).toBeUndefined();
  });

  it("holds no reading with the t after n dropped before a weak vowel beside one that keeps it (#299)", () => {
    const tDropped = [...entries].flatMap(([word, readings]) =>
      readings
        .filter((dropped) =>
          readings.some((full) =>
            full.some(
              (p, i) =>
                p === "T" &&
                full[i - 1] === "N" &&
                /0$/.test(full[i + 1] ?? "") &&
                [...full.slice(0, i), ...full.slice(i + 1)].join(" ").replace(/\d/g, "") ===
                  dropped.join(" ").replace(/\d/g, ""),
            ),
          ),
        )
        .map((reading) => `${word} ${reading.join(" ")}`),
    );
    expect(tDropped).toEqual([]);
  });
});

describe("the hand-written readings of #253", () => {
  /**
   * Each ruled word as CMUdict writes it, beside a partner on the Rhyme Key the
   * ruling sends it to. Built once without the committed supplement and once
   * with it, so each row shows the defect and then the fix.
   */
  const UPSTREAM: [string, Pronunciation[]][] = [
    // #232: the plain -s and -ed forms the one-syllable reading missed.
    ["dialed", [["D", "AY1", "AH0", "L", "D"]]],
    ["wild", [["W", "AY1", "L", "D"]]],
    ["fuels", [["F", "Y", "UW1", "AH0", "L", "Z"]]],
    ["mules", [["M", "Y", "UW1", "L", "Z"]]],
    ["royals", [["R", "OY1", "AH0", "L", "Z"]]],
    ["boils", [["B", "OY1", "L", "Z"]]],
    // #232: three wrong source readings, and `gruel`.
    ["skier", [["S", "K", "AY1", "R"], ["S", "K", "IY1", "ER0"]]],
    ["freer", [["F", "R", "IY1", "ER0"]]],
    ["fire", [["F", "AY1", "ER0"]]],
    ["noir", [["N", "OY1", "R"]]],
    ["boudoir", [["B", "UW1", "D", "OY2", "R"]]],
    ["car", [["K", "AA1", "R"]]],
    ["gruel", [["G", "R", "UW1", "IH0", "L"]]],
    ["cool", [["K", "UW1", "L"]]],
    // #233: a beat on the last syllable that CMUdict does not mark.
    ["heretic", [["HH", "EH1", "R", "AH0", "T", "IH0", "K"]]],
    ["pyramid", [["P", "IH1", "R", "AH0", "M", "IH0", "D"]]],
    ["grid", [["G", "R", "IH1", "D"]]],
    ["drumstick", [["D", "R", "AH1", "M", "S", "T", "IH0", "K"]]],
    ["trick", [["T", "R", "IH1", "K"]]],
    ["blackbird", [["B", "L", "AE1", "K", "B", "ER0", "D"]]],
    ["word", [["W", "ER1", "D"]]],
    ["lookup", [["L", "UH1", "K", "AH0", "P"]]],
    ["cup", [["K", "AH1", "P"]]],
    ["magic", [["M", "AE1", "JH", "IH0", "K"]]],
    // `-ship` carries a beat (ruled 2026-10-28); `worship` is "WUR-shup".
    ["friendship", [["F", "R", "EH1", "N", "D", "SH", "IH0", "P"], ["F", "R", "EH1", "N", "SH", "IH0", "P"]]],
    ["hardship", [["HH", "AA1", "R", "D", "SH", "IH0", "P"]]],
    ["amidships", [["AH0", "M", "IH1", "D", "SH", "IH0", "P", "S"]]],
    ["worship", [["W", "ER1", "SH", "AH0", "P"], ["W", "ER1", "SH", "IH0", "P"]]],
    ["ship", [["SH", "IH1", "P"]]],
    ["ships", [["SH", "IH1", "P", "S"]]],
  ];
  const words = UPSTREAM.map(([w]) => w);
  const upstream: TestInputs = {
    pronunciations: UPSTREAM,
    words,
    prevalence: words.map((w): [string, number] => [w, 2.4]),
  };
  const committed = readFileSync(
    fileURLToPath(new URL("../../data/supplement.dict", import.meta.url)),
    "utf8",
  );
  const before = makeTestIndex(upstream);
  const after = makeTestIndex({ ...upstream, supplement: committed });

  it.each([
    ["wild", "dialed"],
    ["mules", "fuels"],
    ["boils", "royals"],
    ["car", "noir"],
    ["car", "boudoir"],
    ["trick", "heretic"],
    ["grid", "pyramid"],
    ["trick", "drumstick"],
    ["word", "blackbird"],
    ["cup", "lookup"],
    ["ship", "friendship"],
    ["ship", "hardship"],
    ["ships", "amidships"],
  ])("scores %s for %s once the supplement is read, and not before", (seed, word) => {
    expect(before.adjudicate(before.pinSeed(seed), word).outcome).not.toBe("answer");
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).toBe("answer");
  });

  it("scores gruel for cool", () => {
    expect(after.adjudicate(after.pinSeed("cool"), "gruel").outcome).toBe("answer");
  });

  it("stops skier rhyming with fire, where its wrong reading put it, and keeps it with freer", () => {
    expect(before.adjudicate(before.pinSeed("fire", "AY ER"), "skier").outcome).toBe("answer");
    expect(after.adjudicate(after.pinSeed("fire", "AY ER"), "skier")).toMatchObject({
      outcome: "rejected",
      reason: "does-not-rhyme",
    });
    expect(after.adjudicate(after.pinSeed("freer"), "skier").outcome).toBe("answer");
  });

  it("gives -ship its beat on every reading, and leaves worship said WUR-shup", () => {
    expect(before.rhymeKeysOf("friendship")).not.toContain("IH P");
    for (const word of ["friendship", "hardship"]) expect(after.rhymeKeysOf(word)).toEqual(["IH P"]);
    expect(after.rhymeKeysOf("amidships")).toEqual(["IH P S"]);
    // Both of friendship's readings, with and without the D, carry the beat.
    const friendship = after.readingsOf("friendship").map((r) => r.pronunciation.join(" "));
    expect(friendship).toHaveLength(2);
    for (const reading of friendship) expect(reading).toMatch(/SH IH2 P$/);
    expect(after.rhymeKeysOf("worship")).not.toContain("IH P");
    expect(after.adjudicate(after.pinSeed("ship"), "worship").outcome).not.toBe("answer");
  });

  it("leaves a last syllable said with no beat unscored", () => {
    // Out of scope by the ruling: `magic` is a Weak Rhyme for `trick`, never an Answer.
    expect(after.adjudicate(after.pinSeed("trick"), "magic").outcome).not.toBe("answer");
  });
});

describe("the stray final stress of #284", () => {
  /**
   * CMUdict marks the unstressed final "-ee" of these words IY2, which gives
   * them the bare Rhyme Key IY. Built once without the committed supplement and
   * once with it, as #253's rows are.
   */
  const UPSTREAM: [string, Pronunciation[]][] = [
    ["thirty", [["TH", "ER1", "D", "IY2"], ["TH", "ER1", "T", "IY2"]]],
    ["dirty", [["D", "ER1", "T", "IY0"]]],
    ["apology", [["AH0", "P", "AA1", "L", "AH0", "JH", "IY2"]]],
    ["geology", [["JH", "IY0", "AA1", "L", "AH0", "JH", "IY0"]]],
    ["companies", [["K", "AH1", "M", "P", "AH0", "N", "IY2", "Z"]]],
    // Ruled said with a beat at the end, so no line is written for it.
    ["bumblebee", [["B", "AH1", "M", "B", "AH0", "L", "B", "IY2"]]],
    ["tree", [["T", "R", "IY1"]]],
    ["trees", [["T", "R", "IY1", "Z"]]],
  ];
  const words = UPSTREAM.map(([w]) => w);
  const upstream: TestInputs = {
    pronunciations: UPSTREAM,
    words,
    prevalence: words.map((w): [string, number] => [w, 2.4]),
  };
  const committed = readFileSync(
    fileURLToPath(new URL("../../data/supplement.dict", import.meta.url)),
    "utf8",
  );
  const before = makeTestIndex(upstream);
  const after = makeTestIndex({ ...upstream, supplement: committed });

  it.each([
    ["dirty", "thirty"],
    ["geology", "apology"],
  ])("scores %s for %s once the supplement is read, and not before", (word, seed) => {
    expect(before.adjudicate(before.pinSeed(seed), word).outcome).not.toBe("answer");
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).toBe("answer");
  });

  it.each([
    ["thirty", "tree"],
    ["apology", "tree"],
    ["companies", "trees"],
  ])("stops %s scoring for %s", (word, seed) => {
    expect(before.adjudicate(before.pinSeed(seed), word).outcome).toBe("answer");
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).not.toBe("answer");
  });

  it("leaves bumblebee, said with a beat on its -bee, scoring for tree", () => {
    expect(after.adjudicate(after.pinSeed("tree"), "bumblebee").outcome).toBe("answer");
  });
});

describe("the weak endings stress promotion stressed (#298)", () => {
  /**
   * CMUdict writes these endings with a full vowel, unstressed, and stress
   * promotion stresses it: `gutless` scored for `chess` and `comment` for
   * `event`. Built once without the committed supplement and once with it, as
   * #284's rows are.
   */
  const UPSTREAM: [string, Pronunciation[]][] = [
    ["gutless", [["G", "AH1", "T", "L", "EH0", "S"]]],
    ["thankfulness", [["TH", "AE1", "NG", "K", "F", "AH0", "L", "N", "EH0", "S"]]],
    ["comment", [["K", "AA1", "M", "EH0", "N", "T"]]],
    [
      "document",
      [
        ["D", "AA1", "K", "Y", "AH0", "M", "EH0", "N", "T"],
        ["D", "AA1", "K", "Y", "UW0", "M", "EH0", "N", "T"],
      ],
    ],
    ["iceman", [["AY1", "S", "M", "AE0", "N"]]],
    [
      "craftsmen",
      [
        ["K", "R", "AE1", "F", "T", "S", "M", "EH0", "N"],
        ["K", "R", "AE1", "F", "S", "M", "EH0", "N"],
      ],
    ],
    ["yokel", [["Y", "OW1", "K", "EH0", "L"]]],
    ["template", [["T", "EH1", "M", "P", "L", "AH0", "T"], ["T", "EH1", "M", "P", "L", "EY0", "T"]]],
    ["fortune", [["F", "AO1", "R", "CH", "AH0", "N"], ["F", "AO1", "R", "CH", "UW0", "N"]]],
    [
      "darnedest",
      [
        ["D", "AA1", "R", "N", "D", "EH0", "S", "T"],
        ["D", "AA1", "R", "N", "EH0", "S", "T"],
      ],
    ],
    // Ruled right, or said with a beat on the ending, so no line is written.
    ["empress", [["EH1", "M", "P", "R", "EH0", "S"]]],
    ["portent", [["P", "AO1", "R", "T", "EH0", "N", "T"]]],
    ["foment", [["F", "OW1", "M", "EH0", "N", "T"]]],
    ["spiderman", [["S", "P", "AY1", "D", "ER0", "M", "AE0", "N"]]],
    ["chess", [["CH", "EH1", "S"]]],
    ["event", [["IH0", "V", "EH1", "N", "T"]]],
    ["man", [["M", "AE1", "N"]]],
    ["pen", [["P", "EH1", "N"]]],
    ["motel", [["M", "OW0", "T", "EH1", "L"]]],
    ["ate", [["EY1", "T"]]],
    ["noon", [["N", "UW1", "N"]]],
    ["suggest", [["S", "AH0", "G", "JH", "EH1", "S", "T"]]],
  ];
  const words = UPSTREAM.map(([w]) => w);
  const upstream: TestInputs = {
    pronunciations: UPSTREAM,
    words,
    prevalence: words.map((w): [string, number] => [w, 2.4]),
  };
  const committed = readFileSync(
    fileURLToPath(new URL("../../data/supplement.dict", import.meta.url)),
    "utf8",
  );
  const before = makeTestIndex(upstream);
  const after = makeTestIndex({ ...upstream, supplement: committed });

  it.each([
    ["gutless", "chess"],
    ["thankfulness", "chess"],
    ["comment", "event"],
    ["document", "event"],
    ["iceman", "man"],
    ["craftsmen", "pen"],
    ["yokel", "motel"],
    ["template", "ate"],
    ["fortune", "noon"],
    ["darnedest", "suggest"],
  ])("stops %s scoring for %s", (word, seed) => {
    expect(before.adjudicate(before.pinSeed(seed), word).outcome).toBe("answer");
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).not.toBe("answer");
  });

  it.each([
    ["empress", "chess"],
    ["portent", "event"],
    ["foment", "event"],
    ["spiderman", "man"],
  ])("leaves %s, said with a beat on its ending, scoring for %s", (word, seed) => {
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).toBe("answer");
  });
});

describe("the endings stress promotion's coda limit skips (#353)", () => {
  const UPSTREAM: [string, Pronunciation[]][] = [
    ["thyroid", [["TH", "AY1", "R", "OY0", "D"]]],
    ["moped", [["M", "OW1", "P", "T"], ["M", "OW1", "P", "EH0", "D"]]],
    ["excise", [["EH0", "K", "S", "AY1", "S"], ["EH1", "K", "S", "AY0", "Z"]]],
    ["thursdays", [["TH", "ER1", "Z", "D", "EY0", "Z"], ["TH", "ER1", "Z", "D", "IY0", "Z"]]],
    ["victimize", [["V", "IH1", "K", "T", "AH0", "M", "AY0", "Z"]]],
    ["cities", [["S", "IH1", "T", "IY0", "Z"]]],
    ["married", [["M", "EH1", "R", "IY0", "D"]]],
    ["arrows", [["EH1", "R", "OW0", "Z"]]],
    ["void", [["V", "OY1", "D"]]],
    ["head", [["HH", "EH1", "D"]]],
    ["size", [["S", "AY1", "Z"]]],
    ["days", [["D", "EY1", "Z"]]],
    ["bees", [["B", "IY1", "Z"]]],
    ["deed", [["D", "IY1", "D"]]],
    ["nose", [["N", "OW1", "Z"]]],
  ];
  // No reading of its own: the build derives one from `victimize`.
  const words = [...UPSTREAM.map(([w]) => w), "victimizer"];
  const upstream: TestInputs = {
    pronunciations: UPSTREAM,
    words,
    prevalence: words.map((w): [string, number] => [w, 2.4]),
  };
  const committed = readFileSync(
    fileURLToPath(new URL("../../data/supplement.dict", import.meta.url)),
    "utf8",
  );
  const before = makeTestIndex(upstream);
  const after = makeTestIndex({ ...upstream, supplement: committed });

  it.each([
    ["thyroid", "void"],
    ["moped", "head"],
    ["excise", "size"],
    ["victimize", "size"],
    ["thursdays", "days"],
  ])("scores %s for %s once the supplement is read, and not before", (word, seed) => {
    expect(before.adjudicate(before.pinSeed(seed), word).outcome).not.toBe("answer");
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).toBe("answer");
  });

  it.each(["thyroid", "moped", "excise", "victimize", "thursdays", "victimizer"])(
    "keeps every Rhyme Key %s had",
    (word) => {
      expect(before.rhymeKeysOf(word)).not.toEqual([]);
      expect(after.rhymeKeysOf(word)).toEqual(expect.arrayContaining(before.rhymeKeysOf(word)));
    },
  );

  it.each([
    ["cities", "bees"],
    ["married", "deed"],
    ["arrows", "nose"],
  ])("leaves the inflection %s unscored for %s", (word, seed) => {
    expect(after.adjudicate(after.pinSeed(seed), word).outcome).not.toBe("answer");
  });
});
