/**
 * The committed pronunciation supplement, the permanent override layer (ADR-0009):
 * the upstream sources are regenerated each build, so a hand edit there is lost.
 * CMUdict text, parsed by the same parser, plus `#` comments so a stress
 * correction, which changes verdicts, can say why.
 */

import { parseCmudict } from "./cmudict.ts";
import type { Pronunciation } from "./phonology.ts";

export interface SupplementTarget {
  /** Surface form -> its pronunciations (mutated in place). */
  pronunciations: Map<string, Pronunciation[]>;
  /** The wordhood gate (mutated in place); added words are granted wordhood. */
  words: Set<string>;
  /** Proper nouns — read only; the supplement never overrides name-hood. */
  names: ReadonlySet<string>;
}

/** Strip the supplement's `#` comment lines before the CMUdict parser sees them. */
function withoutHashComments(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");
}

/**
 * Each entry overrides every upstream reading of its word (a correction replaces,
 * it does not append) and grants wordhood, unless the word is a name: the
 * supplement never launders a name into a word. It carries no prevalence, so a
 * supplemented word with no row is a Bonus Word.
 */
export function applySupplement(text: string, target: SupplementTarget): void {
  const supplement = parseCmudict(withoutHashComments(text));
  for (const [word, prons] of supplement) {
    target.pronunciations.set(word, prons);
    if (!target.names.has(word)) target.words.add(word);
  }
}
