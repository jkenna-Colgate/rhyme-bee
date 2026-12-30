/**
 * The correction: what an agent proposed for a word whose engine reading is
 * wrong, what approving it writes, and what the editor reads first. Proposing
 * writes nothing (ADR-0017), so the approval names the reading it approves
 * rather than a token for one held on a server. Replace or join, it writes one
 * row, which holds every reading the word has from then on.
 * Never make the supplement append by default: a wrong appended reading goes on
 * making words rhyme, silently.
 */

import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../../../src/phonology.ts";
import { respell } from "../../../src/respelling.ts";
import type { ReadingEvidence } from "../../../src/supplementEvidence.ts";
import type {
  CorrectionMode,
  CorrectionProposal,
  CorrectionWriteResult,
  DayMovement,
} from "../../../scripts/editor/correctionOutcome.ts";

/** The two, in the order the card offers them. */
export const CORRECTION_MODES: readonly CorrectionMode[] = ["replace", "join"];

/** Join needs something to join to, so a word with no reading is offered replace only. */
export function correctionModes(current: readonly ReadingEvidence[]): readonly CorrectionMode[] {
  return current.length === 0 ? ["replace"] : CORRECTION_MODES;
}

/** The button's own words: the choice, as the editor would say it. */
export const CORRECTION_MODE_LABEL: Record<CorrectionMode, string> = {
  replace: "Replace the engine's reading",
  join: "Join it, keeping both",
};

/** What each choice costs, shown before either button is available, since only the editor knows which case applies. */
export const CORRECTION_MODE_CONSEQUENCE: Record<CorrectionMode, string> = {
  replace:
    "Writes one reading to data/supplement.csv, standing in place of every reading the engine " +
    "holds for this word. Right when the upstream reading is simply wrong. If the old reading " +
    "was a legitimate second pronunciation, this takes it away from the player who has it.",
  join:
    "Writes both readings to data/supplement.csv as alternates, in one row, so " +
    "the word is then accepted on either pronunciation. Right when the " +
    "word legitimately holds two. If the old reading is simply wrong, this leaves it making " +
    "words rhyme that should not.",
};

/** The reach of a correction, said before approval: it changes the word on every day, like a demotion. */
export const CORRECTION_REACH =
  "A correction changes this word on every day, not just this one — every Puzzle that holds " +
  "it is re-read against the new pronunciation. That is what makes it different from an add, " +
  "which only fills a gap. The days on the word's Rhyme Keys before and after are rechecked " +
  "once it lands, and what moved is reported below.";

/** The days a correction actually changed, out of every day it reached. */
export function movedDays(result: CorrectionWriteResult): DayMovement[] {
  return result.days.filter((day) => day.moved);
}

/**
 * A proposal the add path already made (`agent-reading-failed-verification`),
 * turned into one the approve card reads rather than asked for again, which
 * would cost agent time and throw away the reading being judged. `reaches` is
 * recomputed, not assumed false from the outcome's name.
 */
export function honestReading(
  word: string,
  target: RhymeKey,
  proposed: Pronunciation,
): CorrectionProposal {
  return {
    outcome: "proposed",
    word,
    target,
    current: [],
    phonemes: proposed,
    key: rhymeKeyOf(proposed),
    respelling: respell(proposed),
    reaches: rhymeKeyOf(proposed) === target,
  };
}
