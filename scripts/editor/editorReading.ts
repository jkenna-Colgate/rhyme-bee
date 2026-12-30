/**
 * Pure parser for an agent's authored reading. A bug here would silently defer
 * every word composition could not resolve. Deliberately narrow: `verifyReading`
 * (ADR-0014) bounds a wrong parse, so refusing a real reading costs one deferred word.
 */

import { isPhoneme, type Pronunciation } from "../../src/phonology.ts";

/** The last non-empty line, because an agent asked for phonemes alone still sometimes writes a sentence first. */
export function parseReading(output: string): Pronunciation | null {
  const lines = output.trim().split(/\r?\n/).filter((line) => line.trim() !== "");
  const last = lines[lines.length - 1] ?? "";
  // An empty reply arrives as one empty token, which is refused as a phoneme.
  const phonemes = last.trim().toUpperCase().split(/\s+/);
  return phonemes.every(isPhoneme) ? phonemes : null;
}
