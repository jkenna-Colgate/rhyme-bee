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

export function isVowel(phoneme: Phoneme): phoneme is Vowel {
  return /[0-2]$/.test(phoneme);
}

/** Bare vowel symbols, for callers holding Rhyme Key strings, where `isVowel` has no stress digit to read. */
const VOWEL_SOUNDS = new Set([
  "AA", "AE", "AH", "AO", "AW", "AY", "EH", "ER", "EY", "IH", "IY", "OW", "OY", "UH", "UW",
]);

export function isVowelSound(sound: Phoneme): boolean {
  return VOWEL_SOUNDS.has(sound);
}

const CONSONANTS = new Set([
  "B", "CH", "D", "DH", "F", "G", "HH", "JH", "K", "L", "M", "N", "NG", "P", "R", "S", "SH", "T", "TH", "V", "W", "Y", "Z", "ZH",
]);

export function isPhoneme(token: string): token is Phoneme {
  return CONSONANTS.has(token) || (isVowel(token) && isVowelSound(bareSound(token)));
}

export function stressOf(phoneme: Phoneme): 0 | 1 | 2 | null {
  const match = phoneme.match(/([0-2])$/);
  if (!match) return null;
  return Number(match[1]) as 0 | 1 | 2;
}

export function bareSound(phoneme: Phoneme): Phoneme {
  return phoneme.replace(/[0-2]$/, "");
}

/** Keeps the stress: `withSound("AO1", "AA")` is `"AA1"`. */
export function withSound(phoneme: Phoneme, sound: Phoneme): Phoneme {
  return sound + (phoneme.match(/[0-2]$/)?.[0] ?? "");
}

export type Vowel = `${string}${0 | 1 | 2}`;

export function withStress(vowel: Vowel, stress: 0 | 1 | 2): Vowel {
  return `${bareSound(vowel)}${stress}`;
}

/** Primary or secondary: either can open a Rhyme Key (ADR-0001). */
export function isStressed(phoneme: Phoneme): boolean {
  const stress = stressOf(phoneme);
  return stress === 1 || stress === 2;
}

/** The vowel that opens the reading's Rhyme Key. */
export function lastStressedIndex(pronunciation: Pronunciation): number | null {
  for (let i = pronunciation.length - 1; i >= 0; i--) {
    if (isStressed(pronunciation[i]!)) return i;
  }
  return null;
}

export function rhymeKeyOf(pronunciation: Pronunciation): RhymeKey | null {
  const start = lastStressedIndex(pronunciation);
  if (start === null) return null;
  return pronunciation
    .slice(start)
    .map(bareSound)
    .join(" ");
}
