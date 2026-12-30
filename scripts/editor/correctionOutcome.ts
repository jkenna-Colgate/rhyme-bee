/** The correction endpoint's wire shapes, apart from the Node module that builds them so the browser can import them. */

import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import type { PuzzleFacts } from "../../src/schedule.ts";
import type { ScheduledSeedWordCheck } from "../../src/seedWord.ts";
import type { ReadingEvidence } from "../../src/supplementEvidence.ts";
import type { RebuildResult } from "./rebuildResult.ts";

/** Which of the two a correction is. The editor's choice, never the tool's. */
export type CorrectionMode = "replace" | "join";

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
  /** True when the word already reads on the target: the resolved case. */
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
  /** The readings appended to `data/supplement.csv`, in the order they were written. */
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
