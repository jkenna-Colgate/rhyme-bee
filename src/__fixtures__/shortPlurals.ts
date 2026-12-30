/**
 * Short plurals (`ups`), and words that only look like them (`has`): does a
 * three-letter `-s` form reach its base, and only when the sound agrees?
 * Hand-built, so the assertions stay put when the pinned sources change.
 */

import type { Pronunciation } from "../phonology.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";
import { buildSlice } from "./build.ts";

const KNOWNNESS_THRESHOLD = 0.0;

const p = (...phonemes: string[]): Pronunciation[] => [phonemes];

const pronunciations = new Map<string, Pronunciation[]>([
  // AH P S, a Shadow Key: every member is a plural of a word in the `up` family.
  ["ups", p("AH1", "P", "S")],
  ["cups", p("K", "AH1", "P", "S")],
  ["pups", p("P", "AH1", "P", "S")],
  // IH N Z: likewise. `in` reads two ways; only the stressed one can be a base.
  ["ins", p("IH1", "N", "Z")],
  ["pins", p("P", "IH1", "N", "Z")],
  ["wins", p("W", "IH1", "N", "Z")],
  // EH L Z: likewise.
  ["els", p("EH1", "L", "Z")],
  ["bells", p("B", "EH1", "L", "Z")],
  ["cells", p("S", "EH1", "L", "Z")],
  // AE Z: `has` is not `ha` + Z, so the family keeps three native members.
  ["has", p("HH", "AE1", "Z")],
  ["jazz", p("JH", "AE1", "Z")],
  ["razz", p("R", "AE1", "Z")],
  // AE S: `gas` is not `ga` + S, for the same reason.
  ["gas", p("G", "AE1", "S")],
  ["mass", p("M", "AE1", "S")],
  ["lass", p("L", "AE1", "S")],
  // AA Z: `was` *is* `wa` + Z, a known miss; `cause`/`pause` keep the family.
  ["was", p("W", "AA1", "Z")],
  ["cause", p("K", "AA1", "Z")],
  ["pause", p("P", "AA1", "Z")],
  // EH S: `yes` *is* `ye` + S, the other known miss.
  ["yes", p("Y", "EH1", "S")],
  ["mess", p("M", "EH1", "S")],
  ["bless", p("B", "L", "EH1", "S")],
  // IH N: `inn` reaches `in` by de-doubling, a candidate no `-s` rule made and
  // no sound test may take away.
  ["inn", p("IH1", "N")],
  // AH S: `bus` has no base to be a plural of, so it stays native.
  ["bus", p("B", "AH1", "S")],
  ["plus", p("P", "L", "AH1", "S")],
  ["thus", p("DH", "AH1", "S")],
]);

/** Every base needs a reading of its own, because the rule compares two readings. */
const baseReadings = new Map<string, Pronunciation[]>([
  ["up", p("AH1", "P")],
  ["in", [["IH0", "N"], ["IH1", "N"]]],
  ["el", p("EH1", "L")],
  ["ha", p("HH", "AA1")],
  ["ga", p("G", "AA1")],
  ["wa", p("W", "AA1")],
  ["ye", [["Y", "IY1"], ["Y", "EH1"]]],
  ["cup", p("K", "AH1", "P")],
  ["pup", p("P", "AH1", "P")],
  ["pin", p("P", "IH1", "N")],
  ["win", p("W", "IH1", "N")],
  ["bell", p("B", "EH1", "L")],
  ["cell", p("S", "EH1", "L")],
]);

/**
 * Every base is scored differently from its plural, so a form that wrongly took its
 * base's knownness would show it. `ups`, `ins` and `els` are absent on purpose:
 * their base carries the score. `el` scores low and is a base, `ha` scores high and
 * is not, so no knownness floor could stand in for the sound test.
 */
const prevalence = new Map<string, number>([
  ["up", 2.0], ["in", 2.5], ["el", -0.324],
  ["ha", 1.28], ["ga", 0.5], ["wa", 0.1], ["ye", 0.3],
  // `has` is absent, as it is from the real norms: if the rule took `ha` as its base, it would turn from
  // Bonus Word to Answer.
  ["gas", 2.0], ["was", 2.4], ["yes", 2.3], ["bus", 1.9],
  ["cups", 1.7], ["pups", 1.5], ["pins", 1.6], ["wins", 1.8],
  ["bells", 1.4], ["cells", 1.6],
  ["jazz", 1.5], ["razz", 0.2], ["mass", 1.8], ["lass", 0.4],
  ["cause", 2.2], ["pause", 1.9], ["mess", 1.9], ["bless", 1.3],
  ["plus", 2.1], ["thus", 1.7],
  ["cup", 2.2], ["pup", 1.4], ["pin", 1.8], ["win", 2.3],
  ["bell", 1.9], ["cell", 2.0],
]);

export function makeShortPluralIndex(): RhymeIndex {
  const readings = new Map([...pronunciations, ...baseReadings]);
  return buildSlice(
    { pronunciations: readings, words: readings.keys(), prevalence },
    KNOWNNESS_THRESHOLD,
  ).index;
}
