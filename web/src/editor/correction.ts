/**
 * The correction: what an agent proposed for a word whose engine reading is
 * wrong, what approving it writes, and what the editor reads first. The wire
 * shapes live here because the browser cannot import the script that builds
 * them. Proposing writes nothing (ADR-0017), so the approval names the reading
 * it approves rather than a token for one held on a server. A join writes the
 * old and new readings as alternate entries, which `parseCmudict` already merges.
 * Never make the supplement append by default: a wrong appended reading goes on
 * making words rhyme, silently.
 */

import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../../../src/phonology.ts";
import { respell } from "../../../src/respelling.ts";
import type { PuzzleFacts } from "../../../src/schedule.ts";
import type { ScheduledSeedWordCheck } from "../../../src/seedWord.ts";
import type { ReadingEvidence } from "../../../src/supplementEvidence.ts";
import type { RebuildResult } from "./add.ts";

/** Which of the two a correction is. The editor's choice, never the tool's. */
export type CorrectionMode = "replace" | "join";

/** The two, in the order the card offers them. */
export const CORRECTION_MODES: readonly CorrectionMode[] = ["replace", "join"];

/** A reading an agent authored, written nowhere, shown beside the engine's current readings. */
export interface CorrectionProposal {
  outcome: "proposed";
  word: string;
  /** The Rhyme Key the Candidate is aimed at. */
  target: RhymeKey;
  /** Every reading the engine holds for this word today. Empty for an honest reading. */
  current: ReadingEvidence[];
  phonemes: Pronunciation;
  /** The proposal's own Rhyme Key, or null when it carries no stressed vowel. */
  key: RhymeKey | null;
  /** The proposal, respelled, so it can be read rather than decoded. */
  respelling: string;
  /**
   * Reported, never enforced: a proposal that misses is the word's honest
   * reading, approved through this same act.
   */
  reaches: boolean;
}

/** The agent did not answer, for any reason. The word waits, and nothing was written. */
export interface CorrectionUnavailable {
  outcome: "agent-unavailable";
  word: string;
  target: RhymeKey;
  current: ReadingEvidence[];
}

/**
 * No correction to make: the word already reaches the target (resolved), or the
 * engine reads it not at all, which wants an add. Nothing is written or asked.
 */
export interface NothingToCorrect {
  outcome: "nothing-to-correct";
  word: string;
  target: RhymeKey;
  current: ReadingEvidence[];
  /** True when the word already reads on the target — the resolved case. */
  rhymesDirectly: boolean;
}

export type CorrectionOutcome = CorrectionProposal | CorrectionUnavailable | NothingToCorrect;

/** One day the correction reached. `before` and `after` are null for a day the index could not build. */
export interface DayMovement {
  date: string;
  seed: string;
  rhymeKey: RhymeKey;
  before: PuzzleFacts | null;
  after: PuzzleFacts | null;
  /** Whether the corrected word was in the day's Answers or Bonus Words. */
  heldBefore: boolean;
  heldAfter: boolean;
  /** True when anything above changed. */
  moved: boolean;
}

/**
 * What an approved correction came to. `rechecked` is the union of the keys
 * before and after, which covers both replace and join.
 */
export interface CorrectionWriteResult {
  word: string;
  mode: CorrectionMode;
  /** The readings appended to `data/supplement.dict`, in the order they were written. */
  written: Pronunciation[];
  keysBefore: RhymeKey[];
  keysAfter: RhymeKey[];
  rechecked: RhymeKey[];
  rebuilt: RebuildResult;
  /** Every scheduled day on a rechecked key. Days with nothing on them included. */
  days: DayMovement[];
  /** The Seed Word test on each day whose Seed Word is this word: empty for none, null when it could not run. */
  seedWords: ScheduledSeedWordCheck[] | null;
}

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
    "Writes one reading to data/supplement.dict, standing in place of every reading the engine " +
    "holds for this word. Right when the upstream reading is simply wrong. If the old reading " +
    "was a legitimate second pronunciation, this takes it away from the player who has it.",
  join:
    "Writes both readings to data/supplement.dict as alternates, which the existing parser " +
    "merges into one set — the word is then accepted on either pronunciation. Right when the " +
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
