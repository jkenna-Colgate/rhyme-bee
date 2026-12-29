import { describe, expect, it } from "vitest";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { makeShortPluralIndex } from "../__fixtures__/shortPlurals.ts";
import { curate } from "../curation.ts";
import type { RhymeIndex } from "../rhymeIndex.ts";

function crossCheck(index: RhymeIndex, label: string) {
  const { families } = curate(index, { sizeBand: { min: 0, max: Infinity } });

  it(`${label}: has families to check`, () => {
    expect(families.length).toBeGreaterThan(0);
  });

  it(`${label}: agrees with buildPuzzle on every Rhyme Key`, () => {
    const divergent: string[] = [];
    for (const family of families) {
      const puzzle = index.buildPuzzle({
        word: family.representative,
        rhymeKey: family.rhymeKey,
      });
      if (
        puzzle.answers.length !== family.answerCount ||
        puzzle.bonusWords.length !== family.bonusCount
      ) {
        divergent.push(
          `${family.rhymeKey} (${family.representative}): ` +
            `curation ${family.answerCount}a/${family.bonusCount}b, ` +
            `puzzle ${puzzle.answers.length}a/${puzzle.bonusWords.length}b`,
        );
      }
    }
    expect(divergent).toEqual([]);
  });

  it(`${label}: excludes the Seed Word from its own Puzzle`, () => {
    const present: string[] = [];
    for (const family of families) {
      const puzzle = index.buildPuzzle({
        word: family.representative,
        rhymeKey: family.rhymeKey,
      });
      const members = [
        ...puzzle.answers.map((a) => a.word),
        ...puzzle.bonusWords.map((b) => b.word),
      ];
      if (members.includes(family.representative)) present.push(family.rhymeKey);
    }
    expect(present).toEqual([]);
  });
}

describe("curation's family tally agrees with buildPuzzle", () => {
  crossCheck(makeTestIndex(), "main fixture");
  // The short plurals exercise the sound-gated lemma rule, which moves words across the tier line.
  crossCheck(makeShortPluralIndex(), "short plurals");
});

describe("curation reaches every family in one traversal", () => {
  // `buildPuzzle` scans every word that has a reading. Done once per Rhyme Key, that is about 134,000 words
  // nearly 20,000 times over on the real index.
  it("scans the word list once, however many Rhyme Keys there are", () => {
    const index = makeTestIndex();
    let scans = 0;
    const realEntries = index.wordhoodEntries.bind(index);
    index.wordhoodEntries = function* countingEntries() {
      scans++;
      yield* realEntries();
    };

    const report = curate(index, { sizeBand: { min: 0, max: Infinity } });

    expect(report.families.length).toBeGreaterThan(1);
    expect(scans).toBe(1);
  });
});
