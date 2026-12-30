// The contrasts Normalisation may never erase (ADR-0010). A row that fails means a rule has overreached:
// change the rule, not the row.

import { describe, expect, it } from "vitest";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { rhymeKeyOf } from "../phonology.ts";
import type { SeedWord } from "../rhymeIndex.ts";

// Given here and not in the shared fixture, where `seed` would join `read`'s one-word family, which the
// curation suite counts on.
const index = makeTestIndex({
  pronunciations: [
    ["seat", [["S", "IY1", "T"]]],
    ["seed", [["S", "IY1", "D"]]],
    ["aid", [["EY1", "D"]]],
    ["attack", [["AH0", "T", "AE1", "K"]]],
    ["adapt", [["AH0", "D", "AE1", "P", "T"]]],
    ["writer", [["R", "AY1", "T", "ER0"]]],
    ["rider", [["R", "AY1", "D", "ER0"]]],
    ["button", [["B", "AH1", "T", "AH0", "N"]]],
    ["sudden", [["S", "AH1", "D", "AH0", "N"]]],
    ["here", [["HH", "IY1", "R"]]],
    ["fear", [["F", "IH1", "R"]]],
    ["fair", [["F", "EH1", "R"]]],
    ["poor", [["P", "UW1", "R"]]],
    ["purr", [["P", "ER1"]]],
    ["tour", [["T", "UH1", "R"]]],
    ["tar", [["T", "AA1", "R"]]],
  ],
  words: [
    "seat", "seed", "aid", "attack", "adapt", "writer", "rider", "button", "sudden",
    "here", "fear", "fair", "poor", "purr", "tour", "tar",
  ],
  prevalence: [
    ["seat", 2.5], ["seed", 2.5], ["aid", 2.5], ["attack", 2.5], ["adapt", 2.3],
    ["writer", 2.5], ["rider", 2.4], ["button", 2.5], ["sudden", 2.5],
    ["here", 2.5], ["fear", 2.5], ["fair", 2.5], ["poor", 2.5], ["purr", 2.1],
    ["tour", 2.5], ["tar", 2.3],
  ],
});

interface Guardrail {
  seed: string;
  submission: string;
  claim: string;
}

const guardrails: Guardrail[] = [
  // An unstressed schwa is not the stressed EY the spelling suggests (ADR-0001).
  { seed: "ate", submission: "chocolate", claim: "final syllable is an unstressed schwa" },
  { seed: "ate", submission: "private", claim: "final syllable is an unstressed schwa" },
  { seed: "ate", submission: "climate", claim: "final syllable is an unstressed schwa" },
  { seed: "ate", submission: "senate", claim: "final syllable is an unstressed schwa" },
  { seed: "ate", submission: "accurate", claim: "final syllable is an unstressed schwa" },
  { seed: "ate", submission: "commensurate", claim: "final syllable is an unstressed schwa" },
  // The low-back merger stops before r (ADR-0010).
  { seed: "far", submission: "for", claim: "pre-rhotic AO is not merged" },
  { seed: "barn", submission: "born", claim: "pre-rhotic AO is not merged" },
  { seed: "card", submission: "cord", claim: "pre-rhotic AO is not merged" },
  // "er" and r are one sound only after "eye", "ow" or "oy" (ADR-0011, 2026-10-07).
  { seed: "fire", submission: "far", claim: "the glide is not the vowel of far" },
  { seed: "fire", submission: "fur", claim: "the glide is not the vowel of fur" },
  { seed: "player", submission: "hair", claim: "er after long a is not plain r" },
  { seed: "lower", submission: "lore", claim: "er after long o is not plain r" },
  // t and d are one sound only where General American taps them (ADR-0011, 2026-10-16).
  { seed: "seat", submission: "seed", claim: "a final t is not a final d" },
  { seed: "eight", submission: "aid", claim: "a final t is not a final d" },
  { seed: "attack", submission: "adapt", claim: "t before a stressed vowel is not tapped" },
  { seed: "writer", submission: "rider", claim: "the vowel before t and d differs after eye" },
  { seed: "button", submission: "sudden", claim: "t before a syllabic n is a glottal stop" },
  // The vowels next to the ones merged before r are still heard apart (ADR-0011, 2026-10-26).
  { seed: "here", submission: "hair", claim: "ih before r is not eh before r" },
  { seed: "fear", submission: "fair", claim: "ih before r is not eh before r" },
  { seed: "fair", submission: "fur", claim: "eh before r is not er" },
  { seed: "poor", submission: "purr", claim: "uu before r is not er" },
  { seed: "tour", submission: "tar", claim: "uu before r is not ah before r" },
];

// Every Rhyme Key the dictionary's own readings give, so a word written two ways (`fire`)
// is held to the row on both.
function seedsOf(word: string): SeedWord[] {
  const keys = new Set(
    index
      .readingsOf(word)
      .filter(({ madeFrom }) => madeFrom === null)
      .map(({ pronunciation }) => rhymeKeyOf(pronunciation)),
  );
  return [...keys].filter((key) => key !== null).map((key) => index.pinSeed(word, key));
}

describe("normalisation guardrails", () => {
  const rows = guardrails.flatMap(({ seed, submission, claim }) => [
    { seed, submission, claim },
    { seed: submission, submission: seed, claim },
  ]);

  for (const { seed, submission, claim } of rows) {
    it(`${seed} + ${submission} -> does-not-rhyme (${claim})`, () => {
      const seeds = seedsOf(seed);
      expect(seeds, `${seed} pins on no Rhyme Key, so the row would pass vacuously`).not.toEqual([]);
      for (const pinned of seeds) {
        expect(index.adjudicate(pinned, submission)).toMatchObject({
          outcome: "rejected",
          reason: "does-not-rhyme",
        });
      }
    });
  }
});
