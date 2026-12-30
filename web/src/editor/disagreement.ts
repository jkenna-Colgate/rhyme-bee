/**
 * The report, never the fix. The endpoint stamps the timestamp, so no sender can scatter records
 * across the queue's order.
 */

import type { AppealReport } from "../../../src/appeal.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import { respell } from "../../../src/respelling.ts";
import type { ReadingEvidence } from "../../../src/supplementEvidence.ts";

/**
 * Built on `AppealReport` and not an `Omit` of `SupplementCandidate`, so a new record field does
 * not silently join this wire.
 */
export interface DisagreementReport extends AppealReport {
  reason: "does-not-rhyme";
}

/**
 * `engineRespelling` is the first reading's, because `adjudicate` builds its own `does-not-rhyme`
 * verdict from `prons[0]`, so it is the reading a player would have been shown.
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
 * A disagreement is the word against a Seed Word, never the word alone: keyed on the word, a second
 * Seed's could not be recorded.
 */
export function disagreementKey(word: string, seedWord: string): string {
  return `${word} ${seedWord}`;
}

export interface DisagreementFailure {
  message: string;
  seedWord: string;
}

/**
 * `null` when the failure is about another Puzzle: it goes stale when the Seed Word changes, not
 * the date.
 */
export function failureFor(
  failure: DisagreementFailure | null,
  seedWord: string | null,
): string | null {
  if (failure === null || seedWord === null) return null;
  return failure.seedWord === seedWord ? failure.message : null;
}
