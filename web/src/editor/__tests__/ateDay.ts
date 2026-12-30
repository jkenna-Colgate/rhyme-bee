import { serialiseDemotion, type Demotion } from "../../../../src/demotions.ts";
import type { PuzzleEntry, RhymeIndex } from "../../../../src/rhymeIndex.ts";
import { TIER_OVERRIDE_HEADER } from "../../../../src/tierOverride.ts";
import { ANSWER_LINE } from "../../../../src/verdict.ts";
import { buildTestIndex, makeTestIndex, type TestInputs } from "../../../../src/__fixtures__/index.ts";
import { tierPickerState } from "../../../dev/editorTierPayload.ts";
import type { DayLists, TierPickerState } from "../retier.ts";

export const ATE = { seed: "ate", key: "EY T" };

export const DATE = "2026-08-09";

/**
 * `kate` is a name `data/words.txt` also calls a word, so until it is demoted the day serves it as an ordinary
 * Answer.
 */
const UNDEMOTED_NAME: TestInputs = { words: ["kate"], prevalence: [["kate", 2.5]] };

export const KATE: Demotion = { word: "kate", reason: "proper-noun" };

const MEASURED = buildTestIndex(UNDEMOTED_NAME).data.prevalence;

export function buildAteDayIndex(inputs: TestInputs = {}): RhymeIndex {
  return makeTestIndex({ ...UNDEMOTED_NAME, ...inputs, knownnessThreshold: ANSWER_LINE });
}

export function listsOf(built: RhymeIndex, family: { seed: string; key: string }): DayLists {
  const puzzle = built.buildPuzzle(built.pinSeed(family.seed, family.key));
  return { answers: puzzle.answers.map(toDayWord), bonusWords: puzzle.bonusWords.map(toDayWord) };
}

function toDayWord(entry: PuzzleEntry) {
  return { word: entry.word, length: entry.length, knownness: entry.knownness };
}

export const words = (list: { word: string }[]) => list.map((w) => w.word).sort();

export function overrideFile(...rows: string[]): string {
  return [TIER_OVERRIDE_HEADER, ...rows, ""].join("\n");
}

export function demotionFile(...demotions: Demotion[]): string {
  return demotions.map(serialiseDemotion).join("");
}

export function stateFor(
  built: RhymeIndex,
  lists: DayLists,
  overrides: string,
  { date = DATE, moves = "" }: { date?: string; moves?: string } = {},
): TierPickerState {
  return tierPickerState({
    date,
    lemmaCandidates: (word) => built.derivation.lemmaCandidates(word),
    lists,
    measured: MEASURED,
    overrides,
    moves,
    knownnessThreshold: ANSWER_LINE,
  });
}
