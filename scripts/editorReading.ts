/**
 * Pure parser for an agent's authored reading. A bug here would silently defer
 * every word composition could not resolve. Deliberately narrow: `verifyReading`
 * (ADR-0014) bounds a wrong parse, so refusing a real reading costs one deferred word.
 */

import type { Pronunciation } from "../src/phonology.ts";

/** ARPAbet phoneme, with an optional stress digit. */
const PHONEME = /^[A-Z]{1,3}[012]?$/;

/** The last non-empty line, because an agent asked for phonemes alone still sometimes writes a sentence first. */
export function parseReading(output: string): Pronunciation | null {
  const lines = output.trim().split(/\r?\n/).filter((line) => line.trim() !== "");
  const last = lines[lines.length - 1] ?? "";
  // An empty reply arrives as one empty token, which is refused as a phoneme.
  const phonemes = last.trim().toUpperCase().split(/\s+/);
  return phonemes.every((p) => PHONEME.test(p)) ? phonemes : null;
}
