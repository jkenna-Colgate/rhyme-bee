/**
 * The Weak Rhyme test (ADR-0020), asked only of a word already no Rhyme. The line
 * is provisional: none tried matched the maintainer's ear, and nothing else reads
 * where it falls, so moving it is a change to this file alone. It reads weak
 * vowels as the dictionary wrote them, not through the weak-vowel merge, which
 * keeps an accepted fault: `aspirin` for `win` is a Weak Rhyme, `muffin` is not.
 */

import { bareSound, isStressed, isVowel, stressOf, type Pronunciation } from "./phonology.ts";

/** The weak vowel that drops out before `l`, `m` or `n` (`delusion` is "zh'n"). */
const MURMURED_VOWEL = "AH";
const MURMURING_CONSONANTS = new Set(["L", "M", "N"]);

/** A reading's last syllable: its rime, as bare sounds, and whether it is stressed. */
interface LastSyllable {
  rime: string;
  stressed: boolean;
}

/**
 * The last syllable of a reading, or null when it cannot carry a Weak Rhyme:
 * no vowel, no consonant after the vowel, or a vowel that is not said.
 */
function lastSyllable(reading: Pronunciation): LastSyllable | null {
  let at = -1;
  for (let i = reading.length - 1; i >= 0; i--) {
    if (isVowel(reading[i]!)) {
      at = i;
      break;
    }
  }
  if (at === -1) return null;
  const vowel = reading[at]!;
  const coda = reading.slice(at + 1);
  if (coda.length === 0) return null;
  const murmured =
    bareSound(vowel) === MURMURED_VOWEL && stressOf(vowel) === 0 && MURMURING_CONSONANTS.has(coda[0]!);
  if (murmured) return null;
  return { rime: [bareSound(vowel), ...coda].join(" "), stressed: isStressed(vowel) };
}

/**
 * Symmetric. `seedReadings` must be only the Seed Word's pinned readings, since a
 * Seed Word is heard one way; `submissionReadings` may be all the word's readings.
 */
export function isWeakRhyme(
  seedReadings: readonly Pronunciation[],
  submissionReadings: readonly Pronunciation[],
): boolean {
  const theirs = submissionReadings.map(lastSyllable).filter((s) => s !== null);
  return seedReadings.some((reading) => {
    const ours = lastSyllable(reading);
    return ours !== null && theirs.some((s) => s.rime === ours.rime && s.stressed !== ours.stressed);
  });
}
