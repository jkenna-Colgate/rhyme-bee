/**
 * Schwa Twins: two Rhyme Keys that differ only by the schwa before a word-final
 * syllabic `L`, `N` or `M`, which ADR-0010's syllabic-consonant rule says nobody
 * hears. Reasoned from the key string, applying that rule's limits: an `AH` past
 * a key's first position is provably unstressed; after a vowel only `L` absorbs
 * the schwa, and not after `IY`, `ER` or `EY`; never after a liquid, so `forum`
 * does not twin with `storm`. Without them `mine` would twin with `lion`.
 *
 * The five constants below restate `normalise.ts`'s private ones, since reading
 * manufacture is frozen (ADR-0011) and offers no seam. If that rule is ever
 * amended, these need the same change.
 */

import { isVowelSound, type RhymeKey } from "./phonology.ts";

/** The schwa, and the sonorants that can carry a syllable without one. */
const SCHWA = "AH";
const SYLLABIFIABLE_SONORANTS = new Set(["L", "N", "M"]);

/** After a vowel, the one sonorant that absorbs the schwa. */
const VOWEL_ABSORBING_SONORANT = "L";

/** The vowels that keep their own syllable in front of the schwa. */
const UNABSORBING_VOWELS = new Set(["IY", "ER", "EY"]);

/** The liquids, which keep their own syllable there too. */
const LIQUIDS = new Set(["L", "R"]);

/** True if the sound immediately before the schwa blocks this pair from twinning. */
function blockedByPreceding(preceding: string, sonorant: string): boolean {
  if (isVowelSound(preceding)) {
    return sonorant !== VOWEL_ABSORBING_SONORANT || UNABSORBING_VOWELS.has(preceding);
  }
  return LIQUIDS.has(preceding);
}

/** The other key of `key`'s pair, from either side, or null; `schwaTwinOf(schwaTwinOf(k)) === k` whenever it is non-null. */
export function schwaTwinOf(key: RhymeKey): RhymeKey | null {
  const parts = key.split(" ");
  const sonorant = parts.at(-1);
  if (sonorant === undefined || !SYLLABIFIABLE_SONORANTS.has(sonorant)) return null;

  const beforeSonorant = parts.at(-2);
  if (beforeSonorant === undefined) return null;

  // A schwa can only ever sit here when it is not the key's first (anchor)
  // element — anything after the anchor is provably unstressed (see above).
  if (beforeSonorant === SCHWA && parts.length >= 3) {
    const preceding = parts.at(-3)!;
    if (blockedByPreceding(preceding, sonorant)) return null;
    return [...parts.slice(0, -2), sonorant].join(" ");
  }

  // Otherwise `key` is the schwa-less candidate: the same restriction applies
  // to whatever precedes the sonorant now, the anchor vowel included.
  const preceding = beforeSonorant;
  if (blockedByPreceding(preceding, sonorant)) return null;
  return [...parts.slice(0, -1), SCHWA, sonorant].join(" ");
}
