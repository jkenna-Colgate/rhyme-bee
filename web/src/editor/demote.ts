/** Re-measured in the browser because a demotion reaches the index only at the next rebuild. */

import { measureAnswers } from "../../../src/curation.ts";
import type { Demotion, DemotionReason } from "../../../src/demotions.ts";
import type { PuzzleFacts } from "../../../src/schedule.ts";
import type { DayLists } from "./retier.ts";

export interface DemotionState {
  /** Every entry in `data/demotions.txt`, not the day's slice. */
  standing: Demotion[];
}

export interface DemotionWriteResult {
  state: DemotionState;
  appended: Demotion;
}

export const DEMOTION_LABEL: Record<DemotionReason, string> = {
  "proper-noun": "It’s a name",
  "not-a-known-word": "It’s not a word",
};

export const DEMOTION_TITLE: Record<DemotionReason, string> = {
  "proper-noun": "Rejected as a Proper Noun — the player is told it is a name",
  "not-a-known-word": "Rejected as not a known word — no claim that it is anybody’s name",
};

export function demotedWords(standing: readonly Demotion[]): ReadonlySet<string> {
  return new Set(standing.map((entry) => entry.word));
}

/** Not after a 409, whose own sentence says the word is already demoted. */
export function showsDemotionReassurance(alreadyDemoted: boolean): boolean {
  return !alreadyDemoted;
}

export interface ShownDay {
  lists: DayLists;
  facts: PuzzleFacts;
}

export function withoutDemoted(
  lists: DayLists,
  facts: PuzzleFacts,
  demoted: ReadonlySet<string>,
): ShownDay {
  if (demoted.size === 0) return { lists, facts };

  const keep = (list: DayLists["answers"]) => list.filter((entry) => !demoted.has(entry.word));
  const answers = keep(lists.answers);
  const bonusWords = keep(lists.bonusWords);
  if (answers.length === lists.answers.length && bonusWords.length === lists.bonusWords.length) {
    return { lists, facts };
  }

  return { lists: { answers, bonusWords }, facts: measureAnswers(answers) };
}
