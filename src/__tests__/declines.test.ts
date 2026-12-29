import { describe, expect, it } from "vitest";
import {
  declineKey,
  declinedPairs,
  isRhymeKeyShape,
  parseDeclines,
  serialiseDecline,
  type Decline,
} from "../declines.ts";

describe("the Declines format", () => {
  it("round-trips a ruling through the file", () => {
    const declines: Decline[] = [
      { word: "docked", rhymeKey: "AA K T" },
      { word: "chocolate", rhymeKey: "EY T" },
    ];
    const text = declines.map(serialiseDecline).join("");

    expect(parseDeclines(text)).toEqual(declines);
  });

  it("reads a Rhyme Key that holds spaces, which is most of them", () => {
    expect(parseDeclines("shellshocked AA K T\n")).toEqual([
      { word: "shellshocked", rhymeKey: "AA K T" },
    ]);
  });

  it("ignores comments, blank lines and hand-alignment", () => {
    const text = [
      "# Rulings the editor has already made. Nothing here changes a verdict.",
      "",
      "docked      AA K T   # heard as a rhyme for `dock`; the reading is right",
      "   ",
      "lbs   AH B AH L",
    ].join("\n");

    expect(parseDeclines(text)).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "lbs", rhymeKey: "AH B AH L" },
    ]);
  });

  it("normalises the word on the way out and on the way back", () => {
    expect(serialiseDecline({ word: "  Docked ", rhymeKey: "AA K T" })).toBe("docked AA K T\n");
    expect(parseDeclines("  Docked   AA K T  \n")).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("drops a malformed line rather than throwing over the whole file", () => {
    const text = [
      "docked",
      "docked aa k t",
      "docked AA K T",
      "docked 42",
    ].join("\n");

    expect(parseDeclines(text)).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("reads an absent file's empty text as no rulings", () => {
    expect(parseDeclines("")).toEqual([]);
  });
});

describe("what is spelled like a Rhyme Key", () => {
  it("takes space-separated ARPABET with the stress digits stripped", () => {
    expect(isRhymeKeyShape("AA K T")).toBe(true);
    expect(isRhymeKeyShape("EY")).toBe(true);
  });

  it("refuses what the parser would drop", () => {
    expect(isRhymeKeyShape("aa k t")).toBe(false); // lower case
    expect(isRhymeKeyShape("AA1 K T")).toBe(false); // stress digits still on
    expect(isRhymeKeyShape("AA  K")).toBe(false); // not collapsed
    expect(isRhymeKeyShape(" AA K")).toBe(false); // not trimmed
    expect(isRhymeKeyShape("")).toBe(false);
    expect(isRhymeKeyShape("42")).toBe(false);
  });

  it("agrees with the parser on every one of them", () => {
    for (const key of ["AA K T", "EY", "aa k t", "AA1 K T", "42"]) {
      expect(parseDeclines(`docked ${key}\n`).length).toBe(isRhymeKeyShape(key) ? 1 : 0);
    }
  });
});

describe("the word-and-key lookup", () => {
  const standing = declinedPairs([{ word: "docked", rhymeKey: "AA K T" }]);

  it("answers the pair it was given", () => {
    expect(standing.has(declineKey("docked", "AA K T"))).toBe(true);
  });

  it("does not answer the same word aimed at another key", () => {
    expect(standing.has(declineKey("docked", "AA K"))).toBe(false);
  });

  it("does not answer another word aimed at the same key", () => {
    expect(standing.has(declineKey("talked", "AA K T"))).toBe(false);
  });

  it("looks a word up under the spelling the queue normalises it to", () => {
    expect(standing.has(declineKey(" Docked ", "AA K T"))).toBe(true);
  });
});
