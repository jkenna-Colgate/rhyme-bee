import { describe, expect, it } from "vitest";
import { parseReading } from "../editorReading.ts";

describe("parseReading", () => {
  it("reads a clean single-line reading", () => {
    expect(parseReading("EY1 T")).toEqual(["EY1", "T"]);
  });

  it("takes the reading out from under a preamble", () => {
    const reply = "Sure — here is the pronunciation:\n\nP L EY2 S HH OW2 L D ER0";
    expect(parseReading(reply)).toEqual(["P", "L", "EY2", "S", "HH", "OW2", "L", "D", "ER0"]);
  });

  it("ignores trailing blank lines and surrounding whitespace", () => {
    expect(parseReading("\n\n  EY1 T  \n\n")).toEqual(["EY1", "T"]);
  });

  it("accepts stress digits 0, 1 and 2 alike", () => {
    expect(parseReading("OW0 OW1 OW2")).toEqual(["OW0", "OW1", "OW2"]);
  });

  it("accepts a reading whose phonemes are separated by more than one space", () => {
    expect(parseReading("EY1   T")).toEqual(["EY1", "T"]);
  });

  it("uppercases a reading an agent wrote in lower case", () => {
    expect(parseReading("ey1 t")).toEqual(["EY1", "T"]);
  });

  it("yields nothing for an empty reply", () => {
    expect(parseReading("")).toBeNull();
  });

  it("yields nothing for a whitespace-only reply", () => {
    expect(parseReading("   \n\t\n  ")).toBeNull();
  });

  it("yields nothing when the last line holds a token that is not ARPAbet", () => {
    expect(parseReading("EY1 T (as in 'ate')")).toBeNull();
    expect(parseReading("I cannot pronounce that word.")).toBeNull();
  });

  it("yields nothing when a stress digit is not one ARPAbet uses", () => {
    expect(parseReading("EY3 T")).toBeNull();
  });

  it("yields nothing for a vowel with no stress, or a consonant with one", () => {
    expect(parseReading("EY T")).toBeNull();
    expect(parseReading("EY1 T1")).toBeNull();
  });

  it("yields nothing when a phoneme is longer than ARPAbet allows", () => {
    expect(parseReading("EYYY1 T")).toBeNull();
  });
});
