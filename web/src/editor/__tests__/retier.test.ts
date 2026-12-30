import { describe, expect, it } from "vitest";
import { measureAnswers } from "../../../../src/curation.ts";
import type { PuzzleEntry, RhymeIndex } from "../../../../src/rhymeIndex.ts";
import { TIER_OVERRIDE_HEADER } from "../../../../src/tierOverride.ts";
import { ANSWER_LINE } from "../../../../src/verdict.ts";
import { buildTestIndex, makeTestIndex } from "../../../../src/__fixtures__/index.ts";
import { tierPickerState } from "../../../dev/editorTierPayload.ts";
import { retierDay, type DayLists } from "../retier.ts";

/** The Tier override sentinels are calibrated for this line (ADR-0015). */
const SHIPPED_THRESHOLD = ANSWER_LINE;

const ATE = { seed: "ate", key: "EY T" };

// The family `gates` is in: it has no prevalence row and tiers on `gate`'s, from a
// *different* family.
const ATES = { seed: "plates", key: "EY T S" };

const MEASURED = buildTestIndex().data.prevalence;

function index(overrides = "", moves = ""): RhymeIndex {
  return makeTestIndex({
    tierOverrides: overrides,
    tierMoves: moves,
    knownnessThreshold: SHIPPED_THRESHOLD,
  });
}

function listsOf(built: RhymeIndex, family: { seed: string; key: string }): DayLists {
  const puzzle = built.buildPuzzle(built.pinSeed(family.seed, family.key));
  return { answers: puzzle.answers.map(toDayWord), bonusWords: puzzle.bonusWords.map(toDayWord) };
}

function toDayWord(entry: PuzzleEntry) {
  return { word: entry.word, length: entry.length, knownness: entry.knownness };
}

function overrideFile(...rows: string[]): string {
  return [TIER_OVERRIDE_HEADER, ...rows, ""].join("\n");
}

function stateFor(built: RhymeIndex, lists: DayLists, overrides: string, moves = "") {
  return tierPickerState({
    date: "2026-08-09",
    lemmaCandidates: (word) => built.derivation.lemmaCandidates(word),
    lists,
    measured: MEASURED,
    overrides,
    moves,
    knownnessThreshold: SHIPPED_THRESHOLD,
  });
}

const words = (list: { word: string }[]) => list.map((w) => w.word).sort();

describe("the picker reproduces the built index before any verdict is applied", () => {
  it("resolves every word in the day to the knownness the index gave it", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const retiered = retierDay(lists, stateFor(built, lists, ""));

    expect(retiered.answers.length).toBeGreaterThan(5);
    for (const word of [...retiered.answers, ...retiered.bonusWords]) {
      expect([word.word, word.knownness]).toEqual([word.word, built.tierOf(word.word).knownness]);
    }
  });

  it("leaves the two lists and the three figures exactly as the day arrived", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const retiered = retierDay(lists, stateFor(built, lists, ""));

    expect(words(retiered.answers)).toEqual(words(lists.answers));
    expect(words(retiered.bonusWords)).toEqual(words(lists.bonusWords));
    expect(retiered.facts).toEqual(measureAnswers(lists.answers));
  });
});

describe("a verdict moves the word and the figures to where a rebuild would put them", () => {
  it("demoting an Answer to a Bonus Word matches a rebuild", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile("collate,bonus,1.8,2026-08-09T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const rebuilt = listsOf(index(file), ATE);

    expect(words(retiered.bonusWords)).toContain("collate");
    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(words(retiered.bonusWords)).toEqual(words(rebuilt.bonusWords));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
  });

  it("marking an Answer rare matches a rebuild, flat bonus and Difficulty and all", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile("adjudicate,answer-rare,1.7,2026-08-09T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const rebuilt = listsOf(index(file), ATE);

    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
    // The rare cutoff is 1.278 and the sentinel is 1.1, so this is Score mass
    // moving into Difficulty rather than a word merely changing list.
    expect(retiered.facts.difficulty).toBeGreaterThan(
      measureAnswers(lists.answers).difficulty,
    );
  });

  it("promoting a Bonus Word to a common Answer matches a rebuild", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    // `sate` is deliberately absent from the fixture's prevalence data, so it
    // defaults to a Bonus Word.
    const file = overrideFile("sate,answer-common,,2026-08-09T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const rebuilt = listsOf(index(file), ATE);

    expect(words(retiered.answers)).toContain("sate");
    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
  });

  it("follows an override on a lemma into the derived form the day actually holds", () => {
    const built = index();
    const lists = listsOf(built, ATES);
    const file = overrideFile("gate,bonus,2.4,2026-08-09T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const rebuilt = listsOf(index(file), ATES);

    expect(words(lists.answers)).toContain("gates");
    expect(words(retiered.bonusWords)).toContain("gates");
    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(words(retiered.bonusWords)).toEqual(words(rebuilt.bonusWords));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
  });

  it("names the word an inherited knownness came from, so the reach is not a mystery", () => {
    const built = index();
    const lists = listsOf(built, ATES);
    const file = overrideFile("gate,bonus,2.4,2026-08-09T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const gates = retiered.bonusWords.find((w) => w.word === "gates")!;

    expect(gates.verdict).toBeNull();
    expect(gates.source).toBe("gate");
    expect(gates.sourceVerdict).toBe("bonus");
  });

  // `none` withdraws a verdict; undoing with `answer-common` would pin the word as
  // common (ADR-0015).
  it("restores the measured value on `none`, matching a rebuild with the same two rows", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile(
      "collate,bonus,1.8,2026-08-09T10:00:00.000Z,",
      "collate,none,1.8,2026-08-09T10:05:00.000Z,",
    );

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const rebuilt = listsOf(index(file), ATE);

    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(retiered.facts).toEqual(measureAnswers(lists.answers));
    expect(retiered.answers.find((w) => w.word === "collate")!.knownness).toBe(1.8);
  });
});

describe("what the day view shows about a word's history", () => {
  it("shows the standing verdict on a word already judged on an earlier visit", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile("collate,bonus,1.8,2026-08-01T10:00:00.000Z,");

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const collate = retiered.bonusWords.find((w) => w.word === "collate")!;

    expect(collate.verdict).toBe("bonus");
    expect(collate.rows).toBe(1);
  });

  it("flags a word carrying more than one row, so a reversal is never invisible", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile(
      "collate,bonus,1.8,2026-08-01T10:00:00.000Z,",
      "collate,none,1.8,2026-08-02T10:00:00.000Z,",
      "collate,answer-rare,1.8,2026-08-03T10:00:00.000Z,",
    );

    const retiered = retierDay(lists, stateFor(built, lists, file));
    const collate = retiered.answers.find((w) => w.word === "collate")!;

    expect(collate.verdict).toBe("answer-rare");
    expect(collate.rows).toBe(3);
  });

  it("carries no verdict and no reversal for a word the file has never named", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const retiered = retierDay(lists, stateFor(built, lists, ""));

    expect(retiered.answers.every((w) => w.verdict === null && w.rows === 0)).toBe(true);
  });
});

describe("the job's moves and the editor's lock, as a rebuild applies them (#270)", () => {
  const BONUS = "collate,bonus,1.8,2026-08-09T10:00:00.000Z,";
  const LOCKED = "collate,bonus,1.8,2026-08-09T10:00:00.000Z,,locked";
  const MOVES = "collate,2026-11-01T00:00:00.000Z,9,10,0.6058\n";

  it("puts a move over the editor's unlocked `bonus`, as a rebuild does", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile(BONUS);

    const retiered = retierDay(lists, stateFor(built, lists, file, MOVES));
    const rebuilt = listsOf(index(file, MOVES), ATE);

    expect(words(retiered.answers)).toContain("collate");
    expect(words(retiered.answers)).toEqual(words(rebuilt.answers));
    expect(retiered.facts).toEqual(measureAnswers(rebuilt.answers));
  });

  it("keeps a word under a locked verdict a Bonus Word, as a rebuild does", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const file = overrideFile(LOCKED);

    const retiered = retierDay(lists, stateFor(built, lists, file, MOVES));
    const rebuilt = listsOf(index(file, MOVES), ATE);

    expect(words(retiered.bonusWords)).toContain("collate");
    expect(words(retiered.bonusWords)).toEqual(words(rebuilt.bonusWords));
  });

  it("marks the word as locked, and as moved", () => {
    const built = index();
    const lists = listsOf(built, ATE);
    const retiered = retierDay(lists, stateFor(built, lists, overrideFile(LOCKED), MOVES));
    const collate = retiered.bonusWords.find((w) => w.word === "collate")!;

    expect(collate).toMatchObject({ verdict: "bonus", locked: true, moved: true });
  });
});
