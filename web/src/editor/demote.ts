/**
 * The day with the demoted words taken out and the figures re-measured, for
 * `retier.ts`'s reason: a demotion reaches the index only at the next rebuild. A
 * demotion takes wordhood, so the word leaves both lists, which no Tier verdict
 * can express. The figures are `measureAnswers` over what is left, so demoting
 * a Bonus Word moves none of them. `demote.test.ts` rebuilds the index to check.
 */

import { measureAnswers } from "../../../src/curation.ts";
import type { Demotion, DemotionReason } from "../../../src/demotions.ts";
import type { PuzzleFacts } from "../../../src/schedule.ts";
import type { DayLists } from "./retier.ts";

/** Everything the demote gesture needs that the day readout does not carry. */
export interface DemotionState {
  /** Every entry in `data/demotions.txt`, not the day's slice, so "already demoted?" needs no request per word. */
  standing: Demotion[];
}

/** What the endpoint answers an accepted demotion with. Declared here because the browser cannot import the endpoint. */
export interface DemotionWriteResult {
  /** The file's own state, re-read after the entry landed. */
  state: DemotionState;
  /** The entry as written, shown rather than described. */
  appended: Demotion;
}

/**
 * The demote buttons' text, shared by the two panels that raise the gesture.
 * Labels name the rejection the player will receive, which is the file's
 * second column.
 */
export const DEMOTION_LABEL: Record<DemotionReason, string> = {
  "proper-noun": "It’s a name",
  "not-a-known-word": "It’s not a word",
};

/** What each button promises, spelled out on hover. */
export const DEMOTION_TITLE: Record<DemotionReason, string> = {
  "proper-noun": "Rejected as a Proper Noun — the player is told it is a name",
  "not-a-known-word": "Rejected as not a known word — no claim that it is anybody’s name",
};

/** The demoted words, by name — all a day needs of the standing list. */
export function demotedWords(standing: readonly Demotion[]): ReadonlySet<string> {
  return new Set(standing.map((entry) => entry.word));
}

/**
 * Whether the write-failed banner's "Nothing was demoted" belongs after a
 * refusal. Not after a 409, whose own sentence says the word is already demoted.
 */
export function showsDemotionReassurance(alreadyDemoted: boolean): boolean {
  return !alreadyDemoted;
}

/** A day's two lists and its three figures, as one thing. */
export interface ShownDay {
  lists: DayLists;
  facts: PuzzleFacts;
}

/**
 * The day without its demoted words. A day holding none is returned untouched,
 * so every figure is either Node's or moved by a correction just made.
 */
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
