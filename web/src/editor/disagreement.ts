/**
 * The editor's disagreement with a reading the index already holds, on a key
 * that is not this day's, recorded as a Candidate on the Appeal queue: the
 * report, never the fix. Nothing here proposes a reading. The endpoint stamps
 * the timestamp, so no sender can scatter records across the queue's order.
 */

import type { RhymeKey } from "../../../src/phonology.ts";
import { respell } from "../../../src/respelling.ts";
import type { ReadingEvidence } from "../../../src/supplementEvidence.ts";

/**
 * A Candidate less its timestamp. Written out rather than an `Omit` of
 * `SupplementCandidate`, so a new record field does not silently join this wire:
 * the endpoint refuses a report with a field outside `REPORT_FIELDS`.
 */
export interface DisagreementReport {
  word: string;
  seedWord: string;
  seedRhymeKey: string;
  /** The only reason this case can produce. */
  reason: "does-not-rhyme";
  engineRespelling: string | null;
}

/**
 * The disagreement over one word, ready to post. `engineRespelling` is the
 * first reading's, because `adjudicate` builds its own `does-not-rhyme` verdict
 * from `prons[0]`, so it is the reading a player would have been shown.
 */
export function disagreementReport(
  word: string,
  readings: readonly ReadingEvidence[],
  seedWord: string,
  seedRhymeKey: RhymeKey,
): DisagreementReport {
  const used = readings[0];
  return {
    word,
    seedWord,
    seedRhymeKey,
    reason: "does-not-rhyme",
    engineRespelling: used ? respell(used.phonemes) : null,
  };
}

/**
 * A disagreement is the word against a Seed Word, never the word alone: keyed
 * on the word, a second Seed's could not be recorded. A space cannot collide,
 * since both halves are `^[a-z]+$`.
 */
export function disagreementKey(word: string, seedWord: string): string {
  return `${word} ${seedWord}`;
}

/** A post that failed, with its Seed Word, so the banner does not outlive the readout it was about. */
export interface DisagreementFailure {
  message: string;
  seedWord: string;
}

/**
 * The failure sentence for a readout aimed at `seedWord`, or `null` when it is
 * about another Puzzle. Read at render: it goes stale when the Seed Word
 * changes, not the date.
 */
export function failureFor(
  failure: DisagreementFailure | null,
  seedWord: string | null,
): string | null {
  if (failure === null || seedWord === null) return null;
  return failure.seedWord === seedWord ? failure.message : null;
}
