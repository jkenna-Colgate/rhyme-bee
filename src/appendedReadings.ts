/**
 * The Answers only Normalisation puts on a day's Rhyme Key (ADR-0021, amended
 * 2026-11-02). Wiktionary's readings pass through the same rules, so a false
 * accept a rule makes is confirmed by that rule (`annual` was never sent for
 * `cool`); what catches it is provenance, every on-key reading being appended.
 */

import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";

/** One reading as the index holds it, marked if Normalisation appended it. */
export interface MarkedReading {
  pronunciation: Pronunciation;
  generated: boolean;
}

/** True when some reading reaches one of `keys`, the Seed Word's and those merged into its family, and every such reading was appended. */
export function reachesKeyOnlyByAppended(readings: readonly MarkedReading[], keys: readonly RhymeKey[]): boolean {
  const on = readings.filter((r) => {
    const key = rhymeKeyOf(r.pronunciation);
    return key !== null && keys.includes(key);
  });
  return on.length > 0 && on.every((r) => r.generated);
}

/** A day's Answers that reach its keys only through appended readings, once each, in alphabetical order. */
export function appendedOnlyAnswers(
  answers: readonly string[],
  keys: readonly RhymeKey[],
  readingsOf: (word: string) => readonly MarkedReading[],
): string[] {
  return [...new Set(answers)].sort().filter((w) => reachesKeyOnlyByAppended(readingsOf(w), keys));
}
