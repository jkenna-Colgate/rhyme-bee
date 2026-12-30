import { describe, expect, it } from "vitest";
import { applyNormalisation } from "../normalise.ts";
import { makeTestIndex, supplementOf } from "../__fixtures__/index.ts";
import { rhymeKeyOf, type Pronunciation } from "../phonology.ts";
import type { RhymeIndex, SeedWord } from "../rhymeIndex.ts";
import { isAccepted, isTiered } from "../verdict.ts";

function target(entries: [string, Pronunciation[]][] = []) {
  return { pronunciations: new Map(entries) };
}

/** Pins on the reading the dictionary wrote: Normalisation gives some words a second Rhyme Key. */
function pinAsWritten(index: RhymeIndex, word: string): SeedWord {
  return index.pinSeed(word, rhymeKeyOf(index.readingsOf(word)[0]!.pronunciation)!);
}

describe("applyNormalisation", () => {
  it("merges AO into AA, keeping the stress digit", () => {
    const data = target([["talked", [["T", "AO1", "K", "T"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("talked")).toEqual([["T", "AA1", "K", "T"]]);
  });

  it("replaces the reading rather than appending a variant", () => {
    // A variant would leave the screen showing two vowels for one rhyme (ADR-0010).
    const data = target([["balked", [["B", "AO1", "K", "T"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("balked")).toHaveLength(1);
  });

  it("leaves AO alone immediately before R", () => {
    const data = target([["for", [["F", "AO1", "R"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("for")).toEqual([["F", "AO1", "R"]]);
  });

  it("merges AO before L — `ball` takes the `doll` vowel", () => {
    const data = target([["ball", [["B", "AO1", "L"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("ball")).toEqual([["B", "AA1", "L"]]);
  });

  it("decides each AO on its own position within one reading", () => {
    // `waterborne` has both: AO1 before T merges, AO2 before R does not.
    const data = target([
      ["waterborne", [["W", "AO1", "T", "ER0", "B", "AO2", "R", "N"]]],
    ]);
    applyNormalisation(data);

    expect(data.pronunciations.get("waterborne")).toEqual([
      ["W", "AA1", "T", "ER0", "B", "AO2", "R", "N"],
    ]);
  });

  it("collapses readings that the merge makes identical", () => {
    const data = target([["dog", [["D", "AO1", "G"], ["D", "AA1", "G"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("dog")).toEqual([["D", "AA1", "G"]]);
  });

  it("leaves a reading with no AO untouched", () => {
    const data = target([["docked", [["D", "AA1", "K", "T"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("docked")).toEqual([["D", "AA1", "K", "T"]]);
  });
});

describe("a normalised index adjudicates", () => {
  const index = makeTestIndex();
  const docked = index.pinSeed("docked");

  it.each(["talked", "walked", "balked", "stalked", "hawked"])(
    "accepts %j for the Seed Word `docked`",
    (submission) => {
      expect(index.adjudicate(docked, submission).outcome).toBe("answer");
    },
  );

  it("pins `docked` to the Rhyme Key AA K T", () => {
    expect(docked.rhymeKey).toBe("AA K T");
  });

  it("gives `talked` one Rhyme Key, not two — the merge is not a variant", () => {
    expect(index.rhymeKeysOf("talked")).toEqual(["AA K T"]);
    expect(index.isAmbiguous("talked")).toBe(false);
  });

  it("rhymes `ball` with `doll` — pre-lateral position is merged", () => {
    expect(index.adjudicate(index.pinSeed("doll"), "ball").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("ball"), "doll").outcome).toBe("answer");
  });
});

describe("a normalised respelling", () => {
  const index = makeTestIndex();
  const docked = index.pinSeed("docked");

  it("shows the merged vowel, so an acceptance reads as a rhyme", () => {
    const verdict = index.adjudicate(docked, "talked");
    expect(verdict).toMatchObject({ outcome: "answer", respelling: "TAH-kt" });
    expect(index.buildPuzzle(docked).seedRespelling).toBe("DAH-kt");
  });

  it("shares the rhyming tail of the Seed Word's respelling", () => {
    // Without the D of "DAH-kt", which is `docked`'s onset.
    const tail = index.buildPuzzle(docked).seedRespelling.slice(1).toLowerCase();

    for (const submission of ["talked", "walked", "balked", "stalked", "hawked"]) {
      const verdict = index.adjudicate(docked, submission);
      expect(isAccepted(verdict)).toBe(true);
      if (isTiered(verdict)) {
        expect(verdict.respelling.toLowerCase()).toContain(tail);
      }
    }
  });
});

describe("normalisation runs after the committed supplement", () => {
  it("applies the accent specification to a hand-authored reading too", () => {
    const index = makeTestIndex({ supplement: supplementOf({ chalked: "CH AO1 K T" }) });

    expect(index.adjudicate(index.pinSeed("docked"), "chalked").outcome).toBe("bonus");
  });
});

describe("weak ih and weak uh after the stressed vowel are one sound (#260)", () => {
  // Readings from CMUdict, which spells one ending both ways (ADR-0011, 2026-10-07). `created` keeps only
  // its weak "uh" one.
  const index = makeTestIndex({
    pronunciations: [
      ["facility", [["F", "AH0", "S", "IH1", "L", "IH0", "T", "IY0"]]],
      ["utility", [["Y", "UW0", "T", "IH1", "L", "AH0", "T", "IY0"]]],
      ["abated", [["AH0", "B", "EY1", "T", "IH0", "D"]]],
      ["annotated", [
        ["AE2", "N", "AH0", "T", "EY1", "T", "IH0", "D"],
        ["AE1", "N", "AH0", "T", "EY2", "T", "AH0", "D"],
      ]],
      ["created", [["K", "R", "IY0", "EY1", "T", "AH0", "D"]]],
      ["collection", [["K", "AH0", "L", "EH1", "K", "SH", "AH0", "N"]]],
      ["direction", [
        ["D", "ER0", "EH1", "K", "SH", "AH0", "N"],
        ["D", "IY0", "R", "EH1", "K", "SH", "IH0", "N"],
        ["D", "AY0", "R", "EH1", "K", "SH", "IH0", "N"],
        ["D", "IH0", "R", "EH1", "K", "SH", "IH0", "N"],
      ]],
    ],
    words: ["facility", "utility", "abated", "annotated", "created", "collection", "direction"],
    prevalence: [
      ["facility", 2.5], ["utility", 2.5], ["abated", 1.5], ["annotated", 1.7],
      ["created", 2.5], ["collection", 2.4], ["direction", 2.3],
    ],
  });

  it("rhymes `utility` with `facility`, and the reverse", () => {
    expect(index.adjudicate(index.pinSeed("facility"), "utility").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("utility"), "facility").outcome).toBe("answer");
  });

  it("rhymes `abated` with `created`, the `annotated` family written with weak uh", () => {
    expect(index.adjudicate(index.pinSeed("abated"), "created").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("created"), "abated").outcome).toBe("answer");
  });

  it("hears `annotated` one way, so it pins with no key given", () => {
    // Its two readings differ in the Rhyme Key only by the weak vowel written, and the t is tapped.
    expect(index.rhymeKeysOf("annotated")).toEqual(["EY D AH D"]);
    expect(index.adjudicate(index.pinSeed("annotated"), "abated").outcome).toBe("answer");
  });

  it("files every `direction` reading under the `collection` key", () => {
    expect(index.rhymeKeysOf("direction")).not.toContain("EH K SH IH N");
    const seed = index.pinSeed("direction", "EH K SH AH N");
    expect(index.adjudicate(seed, "collection").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("collection", "EH K SH AH N"), "direction").outcome)
      .toBe("answer");
  });

  it("leaves a weak vowel before the stressed one as written, since no Rhyme reaches it", () => {
    const data = target([["direction", [["D", "IH0", "R", "EH1", "K", "SH", "IH0", "N"]]]]);
    applyNormalisation(data);

    expect(data.pronunciations.get("direction")).toEqual([
      ["D", "IH0", "R", "EH1", "K", "SH", "AH0", "N"],
    ]);
  });
});

describe("the weak vowel a Weak Rhyme reads is the one the dictionary wrote (#260)", () => {
  // A Weak Rhyme reads the weak vowel as written, so `aspirin` is one for `win` and `muffin` is not (ADR-0020).
  const index = makeTestIndex({
    pronunciations: [
      ["aspirin", [["AE1", "S", "P", "R", "IH0", "N"]]],
      ["muffin", [["M", "AH1", "F", "AH0", "N"]]],
      ["magic", [["M", "AE1", "JH", "IH0", "K"]]],
      ["trick", [["T", "R", "IH1", "K"]]],
    ],
    words: ["aspirin", "muffin", "magic", "trick"],
    prevalence: [["aspirin", 2.3], ["muffin", 2.4], ["magic", 2.5], ["trick", 2.5]],
  });

  it("keeps the written ih of `aspirin` and `magic`, where a Rhyme reads uh", () => {
    expect(index.rhymeKeysOf("magic")).toEqual(["AE JH AH K"]);
    expect(index.unmergedReadingsOf("magic")).toEqual([["M", "AE1", "JH", "IH0", "K"]]);
    expect(index.unmergedReadingsOf("aspirin")).toEqual([["AE1", "S", "P", "R", "IH0", "N"]]);
  });

  it("gives a word the merge never touched its ordinary readings", () => {
    expect(index.unmergedReadingsOf("trick")).toEqual([["T", "R", "IH1", "K"]]);
    expect(index.unmergedReadingsOf("muffin")).toEqual(index.readingsOf("muffin").map((r) => r.pronunciation));
  });
});

describe("after eye, ow or oy, er and plain r read as each other (#261)", () => {
  // Readings as CMUdict writes them: some words both ways, some with "er" only, some with plain r only
  // (ADR-0011, 2026-10-07).
  const index = makeTestIndex({
    pronunciations: [
      ["fire", [["F", "AY1", "ER0"], ["F", "AY1", "R"]]],
      ["higher", [["HH", "AY1", "ER0"]]],
      ["expire", [["IH0", "K", "S", "P", "AY1", "R"]]],
      ["hour", [["AW1", "ER0"], ["AW1", "R"]]],
      ["flour", [["F", "L", "AW1", "ER0"], ["F", "L", "AW1", "R"]]],
      ["power", [["P", "AW1", "ER0"]]],
      ["dower", [["D", "AW1", "R"]]],
      ["vampire", [["V", "AE1", "M", "P", "AY0", "R"]]],
      ["fiery", [["F", "AY1", "ER0", "IY0"]]],
      ["expiry", [["EH2", "K", "S", "P", "AY1", "R", "IY0"]]],
    ],
    words: ["fire", "higher", "expire", "hour", "flour", "power", "dower", "vampire", "fiery", "expiry"],
    prevalence: [
      ["fire", 2.5], ["higher", 2.5], ["expire", 2.3], ["hour", 2.5],
      ["flour", 2.4], ["power", 2.5], ["dower", 1.2], ["vampire", 2.3],
      ["fiery", 2.4], ["expiry", 2.3],
    ],
  });

  it("rhymes `higher` with `fire`, in both orders", () => {
    expect(index.adjudicate(index.pinSeed("higher", "AY ER"), "fire").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("fire", "AY ER"), "higher").outcome).toBe("answer");
  });

  it("rhymes `expire`, written with plain r only, with `higher`, written with er only", () => {
    expect(index.adjudicate(index.pinSeed("expire", "AY R"), "higher").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("higher", "AY ER"), "expire").outcome).toBe("answer");
  });

  it("rhymes `vampire`, whose unstressed eye a Rhyme hears stressed, with `higher`", () => {
    expect(index.adjudicate(index.pinSeed("higher", "AY ER"), "vampire").outcome).toBe("answer");
  });

  it("rhymes `hour`, `flour` and `power` with one another, and `dower` with all three", () => {
    for (const seed of ["hour", "flour", "power"]) {
      const pinned = index.pinSeed(seed, "AW ER");
      for (const word of ["hour", "flour", "power", "dower"].filter((w) => w !== seed)) {
        expect(index.adjudicate(pinned, word).outcome, `${word} for ${seed}`).toBe("answer");
      }
    }
    expect(index.adjudicate(index.pinSeed("dower", "AW R"), "power").outcome).toBe("answer");
  });

  it("rhymes `fiery` with `expiry` in both orders, where a vowel follows the er or the r", () => {
    expect(index.adjudicate(index.pinSeed("expiry", "AY R IY"), "fiery").outcome).toBe("answer");
    expect(index.adjudicate(index.pinSeed("fiery", "AY ER IY"), "expiry").outcome).toBe("answer");
  });

  it("pins `power` only on the reading the dictionary wrote", () => {
    expect(() => index.pinSeed("power", "AW R")).toThrow(/generated variant/);
  });
});

describe("t and d after a vowel or r, before a weak vowel, are one sound (#262)", () => {
  // Readings as CMUdict writes them. General American says the t and the d as one tap (ADR-0011,
  // 2026-10-16).
  const index = makeTestIndex({
    pronunciations: [
      ["latter", [["L", "AE1", "T", "ER0"]]],
      ["ladder", [["L", "AE1", "D", "ER0"]]],
      ["metal", [["M", "EH1", "T", "AH0", "L"]]],
      ["medal", [["M", "EH1", "D", "AH0", "L"]]],
      ["computer", [["K", "AH0", "M", "P", "Y", "UW1", "T", "ER0"]]],
      ["ruder", [["R", "UW1", "D", "ER0"]]],
      ["quarter", [["K", "W", "AO1", "R", "T", "ER0"]]],
      ["disorder", [["D", "IH0", "S", "AO1", "R", "D", "ER0"]]],
      ["charity", [["CH", "EH1", "R", "IH0", "T", "IY0"]]],
      ["parody", [["P", "EH1", "R", "AH0", "D", "IY0"]]],
      ["shouted", [["SH", "AW1", "T", "IH0", "D"]]],
      ["crowded", [["K", "R", "AW1", "D", "AH0", "D"], ["K", "R", "AW1", "D", "IH0", "D"]]],
      ["fighting", [["F", "AY1", "T", "IH0", "NG"]]],
      ["deciding", [["D", "IH2", "S", "AY1", "D", "IH0", "NG"]]],
      ["written", [["R", "IH1", "T", "AH0", "N"]]],
      ["hidden", [["HH", "IH1", "D", "AH0", "N"]]],
      ["curtains", [["K", "ER1", "T", "AH0", "N", "Z"]]],
      ["burdens", [["B", "ER1", "D", "AH0", "N", "Z"]]],
      ["water", [["W", "AO1", "T", "ER0"]]],
    ],
    words: [
      "latter", "ladder", "metal", "medal", "computer", "ruder", "quarter", "disorder",
      "charity", "parody", "shouted", "crowded", "fighting", "deciding", "written",
      "hidden", "curtains", "burdens", "water",
    ],
    prevalence: [
      ["latter", 2.2], ["ladder", 2.5], ["metal", 2.5], ["medal", 2.4], ["computer", 2.5],
      ["ruder", 2.0], ["quarter", 2.5], ["disorder", 2.3], ["charity", 2.5], ["parody", 2.2],
      ["shouted", 2.4], ["crowded", 2.4], ["fighting", 2.5], ["deciding", 2.4],
      ["written", 2.5], ["hidden", 2.5], ["curtains", 2.4], ["burdens", 2.2], ["water", 2.5],
    ],
  });

  it("rhymes `latter` with `ladder`, in both orders", () => {
    expect(index.adjudicate(pinAsWritten(index, "latter"), "ladder").outcome).toBe("answer");
    expect(index.adjudicate(pinAsWritten(index, "ladder"), "latter").outcome).toBe("answer");
  });

  it.each([
    ["metal", "medal"],
    ["computer", "ruder"],
    ["quarter", "disorder"],
    ["charity", "parody"],
    ["shouted", "crowded"],
  ])("rhymes %j with %j, in both orders", (a, b) => {
    expect(index.adjudicate(pinAsWritten(index, a), b).outcome).toBe("answer");
    expect(index.adjudicate(pinAsWritten(index, b), a).outcome).toBe("answer");
  });

  it.each([
    ["fighting", "deciding"],
    ["written", "hidden"],
    ["curtains", "burdens"],
  ])("keeps %j apart from %j, where the t is not a tap", (a, b) => {
    expect(index.adjudicate(pinAsWritten(index, a), b)).toMatchObject({ outcome: "rejected", reason: "does-not-rhyme" });
    expect(index.adjudicate(pinAsWritten(index, b), a)).toMatchObject({ outcome: "rejected", reason: "does-not-rhyme" });
  });

  it("respells the tap as d", () => {
    // An unstressed "er" respells as "ur".
    expect(index.buildPuzzle(pinAsWritten(index, "water")).seedRespelling).toBe("WAH-dur");
  });

  it("hears `metal` one way, though its syllabic reading keeps its t", () => {
    expect(index.rhymeKeysOf("metal")).toEqual(["EH D AH L", "EH T L"]);
    expect(() => index.pinSeed("metal", "EH T L")).toThrow(/generated variant/);
  });
});

describe("a stressed vowel before r is written one way (#263)", () => {
  // Readings from CMUdict; `barbaric` keeps only its `AE1 R` one. Before r, General American has no "ee"
  // against "ih", "oo" against "uu" or "ay" against "eh", and before r and a vowel no "a" against "eh"
  // (ADR-0011, 2026-10-26).
  const index = makeTestIndex({
    pronunciations: [
      ["here", [["HH", "IY1", "R"]]],
      ["near", [["N", "IH1", "R"]]],
      ["hearing", [["HH", "IY1", "R", "IH0", "NG"]]],
      ["cheering", [["CH", "IH1", "R", "IH0", "NG"]]],
      ["engineered", [["EH2", "N", "JH", "AH0", "N", "IY1", "R", "D"]]],
      ["beard", [["B", "IH1", "R", "D"]]],
      ["graybeard", [["G", "R", "EY1", "B", "IY0", "R", "D"]]],
      ["poor", [["P", "UW1", "R"]]],
      ["tour", [["T", "UH1", "R"]]],
      ["menswear", [["M", "EH1", "N", "Z", "W", "EY2", "R"]]],
      ["air", [["EH1", "R"]]],
      ["barbaric", [["B", "AA0", "R", "B", "AE1", "R", "IH0", "K"]]],
      ["generic", [["JH", "AH0", "N", "EH1", "R", "IH0", "K"]]],
    ],
    words: [
      "here", "near", "hearing", "cheering", "engineered", "beard", "graybeard",
      "poor", "tour", "menswear", "air", "barbaric", "generic",
    ],
    prevalence: [
      ["here", 2.5], ["near", 2.5], ["hearing", 2.5], ["cheering", 2.4], ["engineered", 2.3],
      ["beard", 2.5], ["graybeard", 1.9], ["poor", 2.5], ["tour", 2.5], ["menswear", 2.2],
      ["air", 2.5], ["barbaric", 2.3], ["generic", 2.4],
    ],
  });

  it.each([
    ["here", "near"],
    ["hearing", "cheering"],
    ["engineered", "beard"],
    ["poor", "tour"],
    ["menswear", "air"],
    ["barbaric", "generic"],
  ])("rhymes %j with %j, in both orders", (a, b) => {
    expect(index.adjudicate(pinAsWritten(index, a), b).outcome).toBe("answer");
    expect(index.adjudicate(pinAsWritten(index, b), a).outcome).toBe("answer");
  });

  it("writes the stressed vowel the merged way in every position, not only the Rhyme Key's", () => {
    const t = target([["hearsay", [["HH", "IY1", "R", "S", "EY2"]]]]);
    applyNormalisation(t);
    expect(t.pronunciations.get("hearsay")).toEqual([["HH", "IH1", "R", "S", "EY2"]]);
  });

  it("leaves an unstressed vowel before r as written", () => {
    const t = target([["copyreader", [["K", "AA1", "P", "IY0", "R", "IY2", "D", "ER0"]]]]);
    applyNormalisation(t);
    expect(t.pronunciations.get("copyreader")![0]!.slice(0, 5)).toEqual(["K", "AA1", "P", "IY0", "R"]);
  });

  it("leaves \"a\" before r and a consonant as written, so `car` and `care` stay apart", () => {
    const t = target([["nares", [["N", "AE1", "R", "Z"]]]]);
    applyNormalisation(t);
    expect(t.pronunciations.get("nares")).toEqual([["N", "AE1", "R", "Z"]]);
  });

  it("rhymes `graybeard`, whose unstressed vowel a Rhyme hears stressed, with `beard`", () => {
    expect(index.adjudicate(pinAsWritten(index, "beard"), "graybeard").outcome).toBe("answer");
    expect(() => index.pinSeed("graybeard", "IH R D")).toThrow(/generated variant/);
  });
});

describe("stress promotion stops at a vowel the syllabic consonant rule exposed (#290, #86)", () => {
  // Dropping the schwa of an ending such as `-ual` or `-man` leaves last a vowel that was never in a closed
  // final syllable (ADR-0011, 2026-11-02).
  const keysOf = (word: string, readings: Pronunciation[]) => {
    const t = target([[word, readings]]);
    applyNormalisation(t);
    return t.pronunciations.get(word)!.map(rhymeKeyOf);
  };

  it.each<[string, Pronunciation[]]>([
    ["annual", [["AE1", "N", "Y", "UW0", "AH0", "L"]]],
    ["manual", [["M", "AE1", "N", "Y", "UW0", "AH0", "L"]]],
    ["ritual", [["R", "IH1", "CH", "UW0", "AH0", "L"]]],
    ["usual", [["Y", "UW1", "ZH", "AH0", "W", "AH0", "L"], ["Y", "UW1", "ZH", "UW0", "AH0", "L"]]],
  ])("gives `%s` no reading on `UW L`", (word, readings) => {
    expect(keysOf(word, readings)).not.toContain("UW L");
  });

  it.each<[string, string, Pronunciation[]]>([
    ["module", "UW L", [["M", "AA1", "JH", "UW0", "L"]]],
    ["nodule", "UW L", [["N", "AA1", "JH", "UW0", "L"]]],
    ["schedule", "UW L", [["S", "K", "EH1", "JH", "UH0", "L"], ["S", "K", "EH1", "JH", "UW0", "L"]]],
    ["scheduled", "UW L D", [["S", "K", "EH1", "JH", "UH0", "L", "D"], ["S", "K", "EH1", "JH", "UW0", "L", "D"]]],
  ])("keeps `%s` on `%s`, whose final syllable was closed as written", (word, key, readings) => {
    expect(keysOf(word, readings)).toContain(key);
  });

  it.each<[string, string, Pronunciation[]]>([
    ["clergyman", "IY M N", [["K", "L", "ER1", "JH", "IY0", "M", "AH0", "N"]]],
    ["dutiful", "IY F L", [["D", "UW1", "T", "IY0", "F", "AH0", "L"]]],
    ["wearisome", "IY S M", [["W", "IH1", "R", "IY0", "S", "AH0", "M"]]],
  ])("gives `%s` no invented Rhyme Key `%s`", (word, key, readings) => {
    expect(keysOf(word, readings)).not.toContain(key);
  });

  it("still gives `cruel` the syllabic reading on `UW L`, its vowel stressed as written", () => {
    expect(keysOf("cruel", [["K", "R", "UW1", "AH0", "L"]])).toContain("UW L");
  });
});

describe("the reading each appended reading was made from (#374)", () => {
  const madeFrom = (word: string, ...readings: string[]) => {
    const index = makeTestIndex({ pronunciations: [[word, readings.map((r) => r.split(" "))]], words: [word] });
    return index.readingsOf(word).map((r) => [r.pronunciation.join(" "), r.madeFrom?.join(" ") ?? null]);
  };

  it("is held as Normalisation left it, for each rule that appends", () => {
    expect(madeFrom("module", "M AA1 JH UW0 L")).toEqual([
      ["M AA1 JH UW0 L", null],
      ["M AA1 JH UW2 L", "M AA1 JH UW0 L"],
    ]);
    expect(madeFrom("power", "P AW1 ER0")).toEqual([
      ["P AW1 ER0", null],
      ["P AW1 R", "P AW1 ER0"],
    ]);
    // The tap writes a d in the reading the dictionary gave, and leaves the t of the one made from it.
    expect(madeFrom("platinum", "P L AE1 T AH0 N AH0 M")).toEqual([
      ["P L AE1 D AH0 N AH0 M", null],
      ["P L AE1 T AH0 N M", "P L AE1 D AH0 N AH0 M"],
    ]);
  });

  it("is an appended reading where that is what the rule read", () => {
    expect(madeFrom("vampire", "V AE1 M P AY0 R")).toEqual([
      ["V AE1 M P AY0 R", null],
      ["V AE1 M P AY2 R", "V AE1 M P AY0 R"],
      ["V AE1 M P AY2 ER0", "V AE1 M P AY2 R"],
    ]);
  });

  it("is nothing for a reading the dictionary gave, though a rule would make it from another", () => {
    expect(madeFrom("cruel", "K R UW1 AH0 L", "K R UW1 L")).toEqual([
      ["K R UW1 AH0 L", null],
      ["K R UW1 L", null],
    ]);
    expect(madeFrom("fire", "F AY1 ER0", "F AY1 R").map(([, from]) => from)).toEqual([null, null]);
  });

  it("is the one reading left where the merges made two readings one", () => {
    expect(madeFrom("article", "AA1 R T AH0 K AH0 L", "AA1 R T IH0 K AH0 L")).toEqual([
      ["AA1 R D AH0 K AH0 L", null],
      ["AA1 R D AH0 K L", "AA1 R D AH0 K AH0 L"],
    ]);
    // A third reading, not one the dictionary gives, stands after the two that became one.
    expect(madeFrom("article", "AA1 R T AH0 K AH0 L", "AA1 R T IH0 K AH0 L", "AA2 R T IH1 K AH0 L").at(-1)).toEqual([
      "AA2 R T IH1 K L",
      "AA2 R T IH1 K AH0 L",
    ]);
  });
});
