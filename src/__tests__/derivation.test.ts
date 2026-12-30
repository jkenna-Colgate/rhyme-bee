import { describe, expect, it } from "vitest";
import { makeShortPluralIndex } from "../__fixtures__/shortPlurals.ts";
import { Derivation, type DerivationSource } from "../derivation.ts";
import type { Pronunciation } from "../phonology.ts";

const dictionary = new Set<string>([
  "down", "king", "book", "combine", "aid", "stand",
  "find", "mind", "blind", "taste", "waste", "do", "go",
  // Two-letter words the real word list holds, each the tail of a native word.
  "ad", "al", "it",
  "ups", "up", "has", "ha", "gas", "ga",
  // `inn` reaches `in` by de-doubling, a candidate the plural rule never made.
  "inn", "in",
  // `-ie` verbs turn `ie` to `y` before `-ing`.
  "vie", "hogtie",
]);

// The other words above have no reading: only a three-letter `-s` form consults one.
const readings = new Map<string, Pronunciation[]>([
  ["ups", [["AH1", "P", "S"]]],
  ["up", [["AH1", "P"]]],
  ["has", [["HH", "AE1", "Z"]]],
  ["ha", [["HH", "AA1"]]],
  ["gas", [["G", "AE1", "S"]]],
  ["ga", [["G", "AA1"]]],
  ["inn", [["IH1", "N"]]],
  ["in", [["IH1", "N"]]],
]);

class StubSource implements DerivationSource {
  readonly #words: ReadonlySet<string>;
  readonly #readings: ReadonlyMap<string, Pronunciation[]>;

  constructor(
    words: ReadonlySet<string>,
    readings: ReadonlyMap<string, Pronunciation[]>,
  ) {
    this.#words = words;
    this.#readings = readings;
  }

  hasWord(word: string): boolean {
    return this.#words.has(word);
  }

  readingsOf(word: string): Pronunciation[] {
    return this.#readings.get(word) ?? [];
  }
}

const derivation = new Derivation(new StubSource(dictionary, readings));
const withoutReadings = new Derivation(new StubSource(dictionary, new Map()));

describe("isDerived — inflection pass", () => {
  it.each(["downs", "kings", "books"])(
    "treats the plural %j as derived from its base",
    (word) => {
      expect(derivation.isDerived(word)).toBe(true);
    },
  );

  it("treats a past-tense inflection as derived (combined ← combine)", () => {
    expect(derivation.isDerived("combined")).toBe(true);
  });

  it("treats a progressive inflection as derived (aiding ← aid)", () => {
    expect(derivation.isDerived("aiding")).toBe(true);
  });

  it.each(["vying", "hogtying"])(
    "treats %j as derived from its -ie verb, ie turned to y (#240)",
    (word) => {
      expect(derivation.isDerived(word)).toBe(true);
    },
  );
});

describe("isDerived — prefix pass", () => {
  it("catches a prefix on an inflected base (unaided ← un + aided ← aid)", () => {
    expect(derivation.isDerived("unaided")).toBe(true);
  });

  it("catches a prefix on an inflected base (outstanding ← out + standing ← stand)", () => {
    expect(derivation.isDerived("outstanding")).toBe(true);
  });

  it.each(["undo", "redo", "undergo"])("catches a prefix on a two-letter base that is real (%j)", (word) => {
    expect(derivation.isDerived(word)).toBe(true);
  });

  it.each(["read", "real", "unit"])(
    "treats %j as native, though a prefix starts it and a two-letter word ends it (#394)",
    (word) => {
      expect(derivation.isDerived(word)).toBe(false);
    },
  );
});

describe("isDerived — a three-letter plural, when the sound agrees (issue #97)", () => {
  it("treats ups as derived: AH1 P S is up's reading plus a final S", () => {
    expect(derivation.isDerived("ups")).toBe(true);
  });

  it("leaves has native: HH AE1 Z is not ha's HH AA1 plus a Z", () => {
    expect(derivation.isDerived("has")).toBe(false);
  });

  it("leaves gas native, on the same vowel contrast", () => {
    expect(derivation.isDerived("gas")).toBe(false);
  });

  it("leaves a three-letter word that is not an `-s` form exactly as it was", () => {
    expect(derivation.isDerived("inn")).toBe(true);
    expect(withoutReadings.isDerived("inn")).toBe(true);
  });

  it("leaves a longer plural derived with no reading in sight", () => {
    expect(derivation.lemmaCandidates("downs")).toContain("down");
    expect(derivation.isDerived("downs")).toBe(true);
  });
});

describe("isDerived — native words carry their own rhyme content", () => {
  it.each(["down", "find", "mind", "blind", "taste", "waste"])(
    "treats the base word %j as native",
    (word) => {
      expect(derivation.isDerived(word)).toBe(false);
    },
  );
});

describe("the same rule, reached through the Rhyme Index's own adapter", () => {
  const { derivation: indexDerivation } = makeShortPluralIndex();

  it.each(["ups", "ins", "els"])(
    "treats %j as derived, because the sound agrees",
    (word) => {
      expect(indexDerivation.isDerived(word)).toBe(true);
    },
  );

  it.each(["has", "gas"])("leaves %j native, because the vowel disagrees", (word) => {
    expect(indexDerivation.isDerived(word)).toBe(false);
  });

  it("offers the sound-agreeing base as a lemma candidate", () => {
    expect(indexDerivation.lemmaCandidates("ups")).toContain("up");
  });

  it("withholds a base the sound refuses", () => {
    expect(indexDerivation.lemmaCandidates("has")).not.toContain("ha");
  });
});
