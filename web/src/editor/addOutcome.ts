/**
 * The add endpoint's wire shapes: what an add is aimed at, and what came of
 * every word in it. Declared here because the browser cannot import the Node
 * module that builds them, so `scripts/editorAdd.ts` imports them back.
 */

import type { Pronunciation, RhymeKey } from "../../../src/phonology.ts";
import type { ComposedReading, ReadingEvidence } from "../../../src/supplementEvidence.ts";

/** One Rhyme Key and where it came from, printed beside the key so a night's add is auditable from its own output. */
export interface AddTarget {
  target: RhymeKey;
  provenance: string;
  /**
   * The Seed Word behind a scheduled day's aim; absent for a Rhyme Key named
   * outright. The outcome carries it because a recorded disagreement names its
   * Seed Word, and the day on screen may have moved since the batch ran.
   */
  seed?: string;
}

/**
 * An aim taken from a scheduled day, which always has a Seed Word.
 * `AddTarget.seed` stays optional for the command line's `--rhymeKey` aim,
 * which has no Puzzle behind it.
 */
export interface ScheduledAddTarget extends AddTarget {
  seed: string;
}

/** A Proper Noun, refused outright. Not a `deferred` reason: a name is never coming back. */
export interface RefusedNameOutcome {
  outcome: "refused-name";
  word: string;
}

/**
 * A word CMUdict already reads on the target key, so there is nothing to add.
 * That does not put it in the Puzzle: a demoted word has no wordhood, and a
 * word with wordhood still holds a Tier.
 */
export interface AlreadyReadsOutcome {
  outcome: "already-reads";
  word: string;
  readings: ReadingEvidence[];
}

/**
 * A word CMUdict reads, but not on the target key. That wants a correction,
 * not an add, so nothing is written; each reading comes with its key, so the
 * editor sees what the index says now.
 */
export interface ReadsOnAnotherKeyOutcome {
  outcome: "reads-on-another-key";
  word: string;
  readings: ReadingEvidence[];
}

/**
 * A word given a reading and written to `data/supplement.dict`, composed from
 * a compound split (`composed` holds the parts) or authored by the agent
 * (`composed` is null). Both passed the same `verifyReading` (ADR-0014).
 */
export interface WrittenOutcome {
  outcome: "written";
  word: string;
  phonemes: Pronunciation;
  composed: ComposedReading | null;
}

/**
 * A word neither composed nor authored: the agent did not answer, or its
 * reading (`proposed`) failed verification. Appended to the deferred queue so
 * the miss rate is countable and the word is not silently retried.
 */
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

/** One `add` invocation: its aim, and every word's outcome in the order typed. */
export interface AddOutcome {
  target: RhymeKey;
  provenance: string;
  /** The aim's Seed Word, carried through unchanged — see `AddTarget.seed`. */
  seed?: string;
  words: WordOutcome[];
}
