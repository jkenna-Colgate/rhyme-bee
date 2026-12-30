/** The correction endpoint's wire shapes, apart from the Node module that builds them so the browser can import them. */

import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import type { PuzzleFacts } from "../../src/schedule.ts";
import type { ScheduledSeedWordCheck } from "../../src/seedWord.ts";
import type { ReadingEvidence } from "../../src/supplementEvidence.ts";
import type { RebuildResult } from "./rebuildResult.ts";

export type CorrectionMode = "replace" | "join";

export interface CorrectionProposal {
  outcome: "proposed";
  word: string;
  target: RhymeKey;
  current: ReadingEvidence[];
  phonemes: Pronunciation;
  key: RhymeKey | null;
  respelling: string;
  reaches: boolean;
}

export interface CorrectionUnavailable {
  outcome: "agent-unavailable";
  word: string;
  target: RhymeKey;
  current: ReadingEvidence[];
}

export interface NothingToCorrect {
  outcome: "nothing-to-correct";
  word: string;
  target: RhymeKey;
  current: ReadingEvidence[];
  /** False when the engine has no reading of the word, which wants an add. */
  rhymesDirectly: boolean;
}

export type CorrectionOutcome = CorrectionProposal | CorrectionUnavailable | NothingToCorrect;

export interface DayMovement {
  date: string;
  seed: string;
  rhymeKey: RhymeKey;
  before: PuzzleFacts | null;
  after: PuzzleFacts | null;
  heldBefore: boolean;
  heldAfter: boolean;
  moved: boolean;
}

export interface CorrectionWriteResult {
  word: string;
  mode: CorrectionMode;
  written: Pronunciation[];
  keysBefore: RhymeKey[];
  keysAfter: RhymeKey[];
  rechecked: RhymeKey[];
  rebuilt: RebuildResult;
  days: DayMovement[];
  /** Empty when the word is no scheduled Seed Word, null when the test could not run. */
  seedWords: ScheduledSeedWordCheck[] | null;
}
