/**
 * The affix inventory coverage derivation reads, as plain data: a new affix is
 * added here and nowhere else.
 *
 * A prefix's phonemes sit outside the Rhyme Key, so a wrong one is only a wrong
 * respelling; a stress-neutral suffix's land inside it, so a wrong one is a wrong
 * verdict. Each rule refuses a composition that breaks its claim. A prefix never
 * takes primary stress, which respelling would upper-case, moving the emphasis
 * off the rhyming stem. Suffixes that take or move stress (`-hood`, `-ity`,
 * `-ist`) are not configured.
 */

import {
  isStressed,
  isVowel,
  rhymeKeyOf,
  type Phoneme,
  type Pronunciation,
} from "./phonology.ts";

/**
 * One way of building a word from a known stem. `stemsOf` proposes stems from the
 * spelling alone; the caller keeps those the dictionary holds.
 */
export interface AffixRule {
  /** Stable identifier, named in the derived-words report, e.g. `prefix:un`. */
  name: string;
  /** Stems whose reading could compose `word`. Empty when the rule cannot apply. */
  stemsOf(word: string): string[];
  /** Asked once per stem, so a rule can refuse a stem whose readings are really two different words. */
  admits(stemReadings: readonly Pronunciation[]): boolean;
  /** Compose one derived reading from one of the stem's readings, or null. */
  read(stemReading: Pronunciation): Pronunciation | null;
}

/** A prefix: its spelling, and the phonemes it contributes to the front. */
export interface Prefix {
  spelling: string;
  phonemes: Pronunciation;
}

/** A suffix: its spelling, and the phonemes it contributes to the end. */
export interface Suffix {
  spelling: string;
  phonemes: Pronunciation;
}

/** Two letters would admit `re` + `ad` and `un` + `it`, and stems that short already have readings. */
const MIN_STEM_LENGTH = 3;

/**
 * Read both by the composing stage and by `isDerived` (ADR-0008): a prefix only
 * the first knew would make prefixed words score as native and let a Shadow Key
 * back into the Seed pool.
 */
export const PREFIXES: readonly Prefix[] = [
  { spelling: "un", phonemes: ["AH0", "N"] },
  { spelling: "re", phonemes: ["R", "IY0"] },
  { spelling: "out", phonemes: ["AW2", "T"] },
  { spelling: "over", phonemes: ["OW2", "V", "ER0"] },
  { spelling: "mis", phonemes: ["M", "IH0", "S"] },
  { spelling: "non", phonemes: ["N", "AA2", "N"] },
  { spelling: "under", phonemes: ["AH2", "N", "D", "ER0"] },
  { spelling: "inter", phonemes: ["IH2", "N", "T", "ER0"] },
  { spelling: "pre", phonemes: ["P", "R", "IY0"] },
  { spelling: "dis", phonemes: ["D", "IH0", "S"] },
  { spelling: "sub", phonemes: ["S", "AH2", "B"] },
  { spelling: "mid", phonemes: ["M", "IH2", "D"] },
  { spelling: "post", phonemes: ["P", "OW2", "S", "T"] },
  { spelling: "self", phonemes: ["S", "EH2", "L", "F"] },
  { spelling: "semi", phonemes: ["S", "EH2", "M", "IY0"] },
  { spelling: "anti", phonemes: ["AE2", "N", "T", "AY0"] },
  { spelling: "multi", phonemes: ["M", "AH2", "L", "T", "IY0"] },
  { spelling: "super", phonemes: ["S", "UW2", "P", "ER0"] },
  { spelling: "counter", phonemes: ["K", "AW2", "N", "T", "ER0"] },
];

/** Just the spellings, for the callers that judge words rather than sounds. */
export const PREFIX_SPELLINGS: readonly string[] = PREFIXES.map((p) => p.spelling);

/** Refused when the composition would move the Rhyme Key, which happens only when the stem has no stressed vowel. */
function prefixRule({ spelling, phonemes }: Prefix): AffixRule {
  return {
    name: `prefix:${spelling}`,
    stemsOf(word) {
      if (!word.startsWith(spelling)) return [];
      const stem = word.slice(spelling.length);
      return stem.length >= MIN_STEM_LENGTH ? [stem] : [];
    },
    // Any stem: the prefix sits outside the Rhyme Key, so every derived reading
    // carries one of the stem's own keys.
    admits: () => true,
    read(stemReading) {
      const composed = [...phonemes, ...stemReading];
      const stemKey = rhymeKeyOf(stemReading);
      return stemKey !== null && rhymeKeyOf(composed) === stemKey ? composed : null;
    },
  };
}

/**
 * Each suffix's phonemes are the reading CMUdict gives it in the clear majority
 * of its own entries; the minority differ only in an unstressed vowel's quality.
 *
 * Not read by `isDerived`, unlike `PREFIX_SPELLINGS`, on purpose: sharing it would
 * bar three scheduled Seed Words that ADR-0008's Resolution (2026-08-06) accepts
 * as a deviation. Read that before "fixing" it.
 *
 * `-edly` and `-edness` compose from the bare stem because adverbial `-ed` is
 * syllabic: `-ly` on `cussed`'s final `T` would put `cussedly` in the `justly`
 * family. Longest-first ordering in `AFFIX_RULES` tries them before `-ly`/`-ness`.
 */
export const SUFFIXES: readonly Suffix[] = [
  { spelling: "ly", phonemes: ["L", "IY0"] },
  { spelling: "ness", phonemes: ["N", "AH0", "S"] },
  { spelling: "edly", phonemes: ["IH0", "D", "L", "IY0"] },
  { spelling: "edness", phonemes: ["IH0", "D", "N", "AH0", "S"] },
  { spelling: "er", phonemes: ["ER0"] },
  { spelling: "est", phonemes: ["AH0", "S", "T"] },
  { spelling: "ing", phonemes: ["IH0", "NG"] },
  { spelling: "ish", phonemes: ["IH0", "SH"] },
  { spelling: "ful", phonemes: ["F", "AH0", "L"] },
  { spelling: "less", phonemes: ["L", "AH0", "S"] },
  { spelling: "ment", phonemes: ["M", "AH0", "N", "T"] },
];

/** So a suffix can refuse a participle base that its `ed`-prefixed variant owns. */
const SUFFIX_SPELLINGS = new Set(SUFFIXES.map((suffix) => suffix.spelling));

/** True when the two phonemes are the same consonant — a geminate at the seam. */
function geminates(stemEnd: Phoneme | undefined, suffixStart: Phoneme): boolean {
  return stemEnd === suffixStart && !isVowel(suffixStart);
}

/**
 * Degeminates the seam, as CMUdict does (`carefully K EH1 R F AH0 L IY0`): a
 * doubled consonant would sit in the Rhyme Key. Consonants only, since two equal
 * unstressed vowels are two syllables (`murderer` is `M ER1 D ER0 ER0`).
 */
function suffixed(stemReading: Pronunciation, phonemes: Pronunciation): Pronunciation {
  const [first, ...rest] = phonemes;
  if (first === undefined) return [...stemReading];
  return geminates(stemReading.at(-1), first)
    ? [...stemReading, ...rest]
    : [...stemReading, ...phonemes];
}

/**
 * The stem spellings a suffixed word could come from, in a fixed order so the same
 * inputs always compose the same reading: before a vowel-initial suffix a restored
 * silent `e`, then the bare stem; before a consonant-initial one the bare stem
 * alone; then the undoubled final consonant; then a final `i` as `y`. The order
 * is measured (ADR-0011, appendix). `MIN_STEM_LENGTH` applies to each candidate,
 * which admits `use` + `-er` and keeps `at` + `-est` (`attest`) out.
 */
function stemSpellings(base: string, suffixStart: Phoneme): string[] {
  const candidates = isVowel(suffixStart) ? [base + "e", base] : [base];

  if (/([bcdfghjklmnpqrstvwxz])\1$/.test(base)) candidates.push(base.slice(0, -1));
  if (base.endsWith("i")) candidates.push(base.slice(0, -1) + "y");

  return [...new Set(candidates)].filter((stem) => stem.length >= MIN_STEM_LENGTH);
}

/** Where a reading's stressed vowels fall, counted in vowels from the end of the word. */
function stressShape(reading: Pronunciation): string {
  const vowels = reading.filter(isVowel);
  return vowels
    .map((phoneme, i) => (isStressed(phoneme) ? String(vowels.length - i) : ""))
    .filter((mark) => mark !== "")
    .join(",");
}

/**
 * Whether a stem's readings agree on where the stress falls. Where they disagree
 * the spelling is two words (`articulate` the verb ends `L EY2 T`, the adjective
 * `L AH0 T`), a suffix attaches to only one, and nothing says which, so the stem
 * is refused: composing on both put `articulately` in the `lately` family.
 */
function agreeOnStress(readings: readonly Pronunciation[]): boolean {
  return new Set(readings.map(stressShape)).size <= 1;
}

/** Refused unless the derived Rhyme Key is the stem's key extended: the stress-neutrality claim, enforced. */
function suffixRule({ spelling, phonemes }: Suffix): AffixRule {
  return {
    name: `suffix:${spelling}`,
    admits: agreeOnStress,
    stemsOf(word) {
      if (!word.endsWith(spelling)) return [];
      const base = word.slice(0, -spelling.length);
      // A participle base belongs to this suffix's `ed`-prefixed variant where one
      // is configured (`cussedly` is `-edly`'s), and otherwise stays underived.
      // So configuring `-edness` is what makes `-ness` refuse.
      if (base.endsWith("ed") && SUFFIX_SPELLINGS.has(`ed${spelling}`)) return [];
      const start = phonemes[0];
      if (start === undefined) return [];
      // A candidate equal to the word itself would derive the word from itself:
      // `curl` + `y` is `curly`, and `-ly`'s own base + `y` always is.
      return stemSpellings(base, start).filter((stem) => stem !== word);
    },
    read(stemReading) {
      const stemKey = rhymeKeyOf(stemReading);
      if (stemKey === null) return null;
      const composed = suffixed(stemReading, phonemes);
      const key = rhymeKeyOf(composed);
      if (key === null) return null;
      return key === stemKey || key.startsWith(`${stemKey} `) ? composed : null;
    },
  };
}

/** The suffix rules, for the Echo test (`src/echo.ts`). `isDerived` does not read them. */
export const SUFFIX_RULES: readonly AffixRule[] = SUFFIXES.map(suffixRule);

/**
 * Longest spelling first, so `underpay` is `under` + `pay` and not `un` + `derpay`.
 * Ties break on the unique name, so a rebuild cannot reshuffle the order.
 */
export const AFFIX_RULES: readonly AffixRule[] = [
  ...PREFIXES.map((prefix) => ({ spelling: prefix.spelling, rule: prefixRule(prefix) })),
  ...SUFFIXES.map((suffix) => ({ spelling: suffix.spelling, rule: suffixRule(suffix) })),
]
  .sort(
    (a, b) =>
      b.spelling.length - a.spelling.length || a.rule.name.localeCompare(b.rule.name),
  )
  .map((entry) => entry.rule);
