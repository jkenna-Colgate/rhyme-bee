import type { Decline } from "../../../src/declines.ts";
import type { DemotionReason } from "../../../src/demotions.ts";

export interface DeclineWriteResult {
  appended: Decline;
  /** True when the Decline also took an Unconfirmed Rhyme's line off the list. */
  unlisted: boolean;
}

export type DeclineChoice = DemotionReason | "reason-is-correct";

export const DECLINE_CHOICES: readonly DeclineChoice[] = [
  "proper-noun",
  "not-a-known-word",
  "reason-is-correct",
];

export type DeclineWrite = "demotion" | "decline";

const WRITES: Record<DeclineChoice, DeclineWrite> = {
  "proper-noun": "demotion",
  "not-a-known-word": "demotion",
  "reason-is-correct": "decline",
};

export function declineWrites(choice: DeclineChoice): DeclineWrite {
  return WRITES[choice];
}

export function isDemotionDecline(choice: DeclineChoice): choice is DemotionReason {
  return WRITES[choice] === "demotion";
}

export const DECLINE_LABEL: Record<DeclineChoice, string> = {
  "proper-noun": "a Proper Noun",
  "not-a-known-word": "not a word we know",
  "reason-is-correct": "the reason is already right",
};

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
