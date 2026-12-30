import { normaliseWord } from "./cmudict.ts";
import type { RhymeKey } from "./phonology.ts";

export interface Decline {
  word: string;
  rhymeKey: RhymeKey;
}

/** Space-separated ARPABET with the stress digits stripped, as `rhymeKeyOf` emits. */
const RHYME_KEY_SHAPE = /^[A-Z]+( [A-Z]+)*$/;

/** Checks spelling, not that any Puzzle is dealt on the key. */
export function isRhymeKeyShape(value: string): value is RhymeKey {
  return RHYME_KEY_SHAPE.test(value);
}

/** Joined by a tab, which neither a word nor a key contains. */
export function declineKey(word: string, rhymeKey: RhymeKey): string {
  return `${normaliseWord(word)}\t${rhymeKey.trim()}`;
}

export function declinedPairs(declines: readonly Decline[]): ReadonlySet<string> {
  return new Set(declines.map((d) => declineKey(d.word, d.rhymeKey)));
}

export function serialiseDecline(decline: Decline): string {
  return `${normaliseWord(decline.word)} ${decline.rhymeKey.trim()}\n`;
}

/**
 * A malformed line is dropped, unlike in `parseDemotions`: a dropped demotion serves a name as an
 * Answer, while a dropped Decline only brings one Candidate back on the editor's screen.
 */
export function parseDeclines(text: string): Decline[] {
  const out: Decline[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0]!.trim();
    if (line === "") continue;
    const cut = line.search(/\s/);
    if (cut === -1) continue;
    const word = normaliseWord(line.slice(0, cut));
    // The rest of the line, since a Rhyme Key holds spaces.
    const rhymeKey = line.slice(cut + 1).trim().replace(/\s+/g, " ");
    if (word === "" || !isRhymeKeyShape(rhymeKey)) continue;
    out.push({ word, rhymeKey });
  }
  return out;
}
