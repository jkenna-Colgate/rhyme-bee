/**
 * The Decline gesture: its three rulings, what each writes, and the sentence
 * the editor reads before taking it. `proper-noun` and `not-a-known-word` are
 * the existing demote gesture, so there is one demotion path; only
 * `reason-is-correct` writes `data/declines.txt`. A demotion does not settle the
 * Candidate, since the names data still reads `is-a-name`, so clearing it takes
 * a second ruling. The honest-reading Decline is an add, and lives with corrections.
 */

import type { Decline } from "../../../src/declines.ts";
import type { DemotionReason } from "../../../src/demotions.ts";

/**
 * What the endpoint answers an accepted Decline with: the ruling as written, not
 * the refreshed state, which the queue read already derives. Declared here
 * because the browser cannot import the endpoint.
 */
export interface DeclineWriteResult {
  /** The ruling as written, shown rather than described. */
  appended: Decline;
  /** True when the Decline also took an Unconfirmed Rhyme's line off the list. */
  unlisted: boolean;
}

/** The three rulings, in order. The first two are `DemotionReason`s, sent to the demote route. */
export type DeclineChoice = DemotionReason | "reason-is-correct";

export const DECLINE_CHOICES: readonly DeclineChoice[] = [
  "proper-noun",
  "not-a-known-word",
  "reason-is-correct",
];

/** Which of the two files a choice writes. Nothing else writes anything. */
export type DeclineWrite = "demotion" | "decline";

/** A `Record` over the closed union, so a new choice cannot compile without its file. */
const WRITES: Record<DeclineChoice, DeclineWrite> = {
  "proper-noun": "demotion",
  "not-a-known-word": "demotion",
  "reason-is-correct": "decline",
};

/** Which file this ruling is written to — the demotion list, or the Declines. */
export function declineWrites(choice: DeclineChoice): DeclineWrite {
  return WRITES[choice];
}

/** True when this ruling is a demotion. Routing reads the one table, so a new choice cannot be written nowhere. */
export function isDemotionDecline(choice: DeclineChoice): choice is DemotionReason {
  return WRITES[choice] === "demotion";
}

/** The button's own words: the ruling, as the editor would say it. */
export const DECLINE_LABEL: Record<DeclineChoice, string> = {
  "proper-noun": "a Proper Noun",
  "not-a-known-word": "not a word we know",
  "reason-is-correct": "the reason is already right",
};

/**
 * What each ruling will do, shown before it is clicked. A Proper Noun Decline
 * takes wordhood on every day, reversible only by hand, and leaves the Candidate
 * on the queue; left unsaid, the second act looks like the first one failing.
 */
export const DECLINE_CONSEQUENCE: Record<DeclineChoice, string> = {
  "proper-noun":
    "Writes data/demotions.txt. This takes the word's wordhood on every day, not just this " +
    "one — it is removed from every Puzzle that holds it and rejected as a name everywhere. " +
    "Reversing it is a hand edit. The Candidate stays on the queue afterwards, because the " +
    "names data still reads the word as a name; taking it off is a second Decline, of “the " +
    "reason is already right”.",
  "not-a-known-word":
    "Writes data/demotions.txt. This takes the word's wordhood on every day, not just this " +
    "one, and the player is told it is not a word we know. Reversing it is a hand edit.",
  "reason-is-correct":
    "Writes data/declines.txt, and nothing else. No verdict changes anywhere: the engine's " +
    "rejection already says the right thing, and this only stops the Candidate coming back " +
    "on this Rhyme Key.",
};
