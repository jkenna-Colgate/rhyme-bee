/**
 * The standing Declines, keyed on the word and the Rhyme Key together: `docked`
 * declined against `AA K T` must not hide an Appeal against `AA K`. A Decline
 * changes no verdict and only stops a worked queue re-presenting itself, so it
 * stays apart from demotions, which change adjudication.
 *
 *     docked AA K T          # heard as a rhyme for `dock`; the reading is right
 *
 * The key runs to the end of the line, since it contains spaces. A malformed line
 * is dropped, unlike in `parseDemotions`: a dropped demotion serves a name as an
 * Answer, while a dropped Decline only brings one Candidate back on the editor's
 * screen.
 */

import { normaliseWord } from "./cmudict.ts";
import type { RhymeKey } from "./phonology.ts";

/** One standing ruling: this word, aimed at this Rhyme Key, is not an Answer. */
export interface Decline {
  word: string;
  rhymeKey: RhymeKey;
}

/** Space-separated ARPABET with the stress digits stripped, as `rhymeKeyOf` emits. */
const RHYME_KEY_SHAPE = /^[A-Z]+( [A-Z]+)*$/;

/**
 * Shared by the parser and the write route's validator, so a key the route
 * accepts is never one the parser drops. It checks spelling, not that any Puzzle
 * is dealt on the key.
 */
export function isRhymeKeyShape(value: string): value is RhymeKey {
  return RHYME_KEY_SHAPE.test(value);
}

/** The pair as one string, held here so no caller spells it differently. A tab, which neither a word nor a key contains. */
export function declineKey(word: string, rhymeKey: RhymeKey): string {
  return `${normaliseWord(word)}\t${rhymeKey.trim()}`;
}

/** The standing rulings as one lookup, for `declineKey`'s pairs. */
export function declinedPairs(declines: readonly Decline[]): ReadonlySet<string> {
  return new Set(declines.map((d) => declineKey(d.word, d.rhymeKey)));
}

/** One newline-terminated line, the word normalised so the file holds the spelling a Candidate is looked up under. */
export function serialiseDecline(decline: Decline): string {
  return `${normaliseWord(decline.word)} ${decline.rhymeKey.trim()}\n`;
}

/** Blanks and `#` comments skipped; a line that is not a word and a Rhyme Key is dropped (see the header). */
export function parseDeclines(text: string): Decline[] {
  const out: Decline[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0]!.trim();
    if (line === "") continue;
    const cut = line.search(/\s/);
    if (cut === -1) continue;
    const word = normaliseWord(line.slice(0, cut));
    // The key is the rest of the line, collapsed: a Rhyme Key holds spaces, so
    // it cannot be a second whitespace-separated column.
    const rhymeKey = line.slice(cut + 1).trim().replace(/\s+/g, " ");
    if (word === "" || !isRhymeKeyShape(rhymeKey)) continue;
    out.push({ word, rhymeKey });
  }
  return out;
}
