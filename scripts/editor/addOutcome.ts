/** Apart from `editorAdd.ts`, which builds these, because the browser cannot import a Node module. */

import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import type { ComposedReading, ReadingEvidence } from "../../src/supplementEvidence.ts";

export interface AddTarget {
  target: RhymeKey;
  provenance: string;
  /** Absent for a Rhyme Key named outright. Carried here because the day on screen may have moved since the add ran. */
  seed?: string;
}

export interface ScheduledAddTarget extends AddTarget {
  seed: string;
}

export interface RefusedNameOutcome {
  outcome: "refused-name";
  word: string;
}

/** Not the same as being in the Puzzle: a demoted word has no wordhood, and a word with wordhood still holds a Tier. */
export interface AlreadyReadsOutcome {
  outcome: "already-reads";
  word: string;
  readings: ReadingEvidence[];
}

export interface ReadsOnAnotherKeyOutcome {
  outcome: "reads-on-another-key";
  word: string;
  readings: ReadingEvidence[];
}

export interface WrittenOutcome {
  outcome: "written";
  word: string;
  phonemes: Pronunciation;
  /** Null when the agent authored the reading. */
  composed: ComposedReading | null;
}

export interface DeferredOutcome {
  outcome: "deferred";
  word: string;
  reason: "agent-unavailable" | "agent-reading-failed-verification";
  proposed: Pronunciation | null;
}

export type WordOutcome =
  | RefusedNameOutcome
  | AlreadyReadsOutcome
  | ReadsOnAnotherKeyOutcome
  | WrittenOutcome
  | DeferredOutcome;

export interface AddOutcome {
  target: RhymeKey;
  provenance: string;
  seed?: string;
  words: WordOutcome[];
}
