/**
 * Phonemes are CMUdict ARPABET symbols; a vowel ends in its stress digit (`0`
 * unstressed, `1` primary, `2` secondary, ADR-0001). Stress locates a Rhyme Key's
 * start but is stripped from the key, so `ate` (EY1 T) and `impregnate` (... N EY2 T)
 * share `EY T`.
 */

export type Phoneme = string;
export type Pronunciation = Phoneme[];

/** A normalised, comparable Rhyme Key, e.g. "EY T". */
export type RhymeKey = string;

/** True for an ARPABET vowel, i.e. a symbol ending in a stress digit 0/1/2. */
export function isVowel(phoneme: Phoneme): phoneme is Vowel {
  return /[0-2]$/.test(phoneme);
}

/** Bare vowel symbols, for callers holding Rhyme Key strings, where `isVowel` has no stress digit to read. */
const VOWEL_SOUNDS = new Set([
  "AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW",
]);

/** True for an ARPABET vowel symbol with its stress digit already stripped. */
export function isVowelSound(sound: Phoneme): boolean {
  return VOWEL_SOUNDS.has(sound);
}

const CONSONANTS = new Set([
  "B", "CH", "D", "DH", "F", "G", "HH", "JH", "K", "L", "M", "N", "NG", "P", "R", "S", "SH", "T", "TH", "V", "W", "Y", "Z", "ZH",
]);

/** True for one ARPABET phoneme as a reading holds it: a vowel with its stress digit, or a consonant with none. */
export function isPhoneme(token: string): token is Phoneme {
  return CONSONANTS.has(token) || (isVowel(token) && isVowelSound(bareSound(token)));
}

/** The stress digit of a vowel phoneme (0/1/2), or null for a consonant. */
export function stressOf(phoneme: Phoneme): 0 | 1 | 2 | null {
  const match = phoneme.match(/([0-2])$/);
  if (!match) return null;
  return Number(match[1]) as 0 | 1 | 2;
}

/** Strip the stress digit from a phoneme, leaving the bare sound. */
export function bareSound(phoneme: Phoneme): Phoneme {
  return phoneme.replace(/[0-2]$/, "");
}

/** Swap a phoneme's sound while keeping its stress: `withSound("AO1", "AA")` is `"AA1"`. */
export function withSound(phoneme: Phoneme, sound: Phoneme): Phoneme {
  return sound + (phoneme.match(/[0-2]$/)?.[0] ?? "");
}

/** An ARPABET vowel: a phoneme ending in its stress digit. */
export type Vowel = `${string}${0 | 1 | 2}`;

/** Swap a vowel's stress while keeping its sound: `withStress("UW0", 2)` is `"UW2"`. */
export function withStress(vowel: Vowel, stress: 0 | 1 | 2): Vowel {
  return `${bareSound(vowel)}${stress}`;
}

/** True for a vowel carrying primary or secondary stress, either of which can open a Rhyme Key. */
export function isStressed(phoneme: Phoneme): boolean {
  const stress = stressOf(phoneme);
  return stress === 1 || stress === 2;
}

/** The index of the vowel that opens the reading's Rhyme Key, or null if it has none. */
export function lastStressedIndex(pronunciation: Pronunciation): number | null {
  for (let i = pronunciation.length - 1; i >= 0; i--) {
    if (isStressed(pronunciation[i]!)) return i;
  }
  return null;
}

/** The Rhyme Key of one pronunciation, or null if it has no stressed vowel to anchor one. */
export function rhymeKeyOf(pronunciation: Pronunciation): RhymeKey | null {
  const start = lastStressedIndex(pronunciation);
  if (start === null) return null;
  return pronunciation
    .slice(start)
    .map(bareSound)
    .join(" ");
}
