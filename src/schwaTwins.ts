/**
 * Schwa Twins: two Rhyme Keys that differ only by a schwa nobody hears before a
 * word-final `L`, `N` or `M`. They stay two keys because committed files name
 * both, so ask here which keys count as one.
 */

import type { RhymeKey } from "./phonology.ts";
import { SCHWA, schwaDropsBetween } from "./normalise.ts";

/** Every Rhyme Key that counts as `key`: `key` itself first, then its Schwa Twin if it has one. */
export function keysCountingAs(key: RhymeKey): RhymeKey[] {
  const twin = schwaTwinOf(key);
  return twin === null ? [key] : [key, twin];
}

function schwaTwinOf(key: RhymeKey): RhymeKey | null {
  const sounds = key.split(" ");
  const sonorant = sounds.at(-1)!;
  // A key opens on its stressed vowel, so an `AH` in first place (`sun`) is no schwa.
  const hasSchwa = sounds.length > 2 && sounds.at(-2) === SCHWA;
  const opening = sounds.slice(0, hasSchwa ? -2 : -1);
  const before = opening.at(-1);
  if (before === undefined || !schwaDropsBetween(before, sonorant)) return null;
  return [...opening, ...(hasSchwa ? [] : [SCHWA]), sonorant].join(" ");
}
