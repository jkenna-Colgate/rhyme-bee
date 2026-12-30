/**
 * Normalisation: rewrites the stored readings into merged General American before
 * any Rhyme Key is computed, so the verdict and the respelling come from one
 * reading (ADR-0010).
 *
 * It runs after the supplement and coverage derivation, because a hand-written
 * reading is an input to the accent, never an exemption from it.
 *
 * A rule's place in `RULES` is part of the rule, and an appending rule must stay
 * where its reach was measured (ADR-0010, appendix).
 */

import {
  bareSound,
  isStressed,
  isVowel,
  isVowelSound,
  lastStressedIndex,
  rhymeKeyOf,
  stressOf,
  withSound,
  withStress,
  type Phoneme,
  type Pronunciation,
} from "./phonology.ts";
import type { AppendedFrom } from "./appendedReadings.ts";

/**
 * Wordhood is absent on purpose: normalisation restates how a word sounds, never
 * whether it is one.
 */
export interface NormalisationTarget {
  pronunciations: Map<string, Pronunciation[]>;
  /**
   * Filled if given: each word the `scoringOnly` rules changed -> its readings
   * without them, which a Weak Rhyme is worked out from (ADR-0020).
   */
  unmergedReadings?: Map<string, Pronunciation[]>;
  /** Filled if given: each word that gained a reading -> what each of those was made from. */
  appendedFrom?: AppendedFrom;
}

interface Rule {
  name: string;
  /**
   * True for a rule that decides a Rhyme but must not reach the reading a Weak
   * Rhyme is worked out from (ADR-0020).
   */
  scoringOnly?: boolean;
}

interface ReplacingRule extends Rule {
  rewrite(reading: Pronunciation): Pronunciation;
}

interface AppendingRule extends Rule {
  /** True for a rule that makes nothing from a reading an earlier rule appended. */
  givenReadingsOnly?: boolean;
  variantsOf(reading: Pronunciation): Pronunciation[];
}

type NormalisationRule = ReplacingRule | AppendingRule;

const CAUGHT_VOWEL = "AO";
const COT_VOWEL = "AA";
const RHOTIC = "R";

/**
 * Rule 1: the cot–caught merger. `AO` becomes `AA` except before `R` (ADR-0010).
 *
 * It replaces, so the respelling shows the vowel the verdict heard. Before `R` is
 * excluded, or `for` would rhyme with `far`; before `L` is not, so `ball` rhymes
 * with `doll`.
 */
const cotCaughtMerger: ReplacingRule = {
  name: "cot-caught-merger",
  rewrite: mergeCotCaught,
};

function mergeCotCaught(reading: Pronunciation): Pronunciation {
  return reading.map((phoneme, i) =>
    bareSound(phoneme) === CAUGHT_VOWEL && reading[i + 1] !== RHOTIC
      ? withSound(phoneme, COT_VOWEL)
      : phoneme,
  );
}

/** The schwa, and the sonorants that can carry a syllable without one. */
export const SCHWA = "AH";
const SYLLABIFIABLE_SONORANTS = new Set(["L", "N", "M"]);

/** After a vowel, the one sonorant that absorbs the schwa. */
const VOWEL_ABSORBING_SONORANT = "L";

/** The vowels that keep their own syllable in front of the schwa. */
const UNABSORBING_VOWELS = new Set(["IY", "ER", "EY"]);

/** The liquids keep the schwa after them: it is all that parts two syllable peaks. */
const LIQUIDS = new Set(["L", "R"]);

/**
 * True if nobody hears a schwa said after `before` and ahead of a word-final
 * `sonorant`. Sounds may carry their stress digit or not. The limits were
 * measured (ADR-0010, appendix):
 *
 *   - After a vowel, only `L` absorbs the schwa (`cruel`, `towel`); a nasal keeps
 *     it (`ruin` must not rhyme with `moon`). Nor after `IY`, `ER` or `EY`, which
 *     hold their own syllable (`museum` must not rhyme with `dream`).
 *   - Never after a liquid (`forum` must not join `storm`).
 *
 * The `ER` and `EY` limit and the liquid limit stand provisional (ADR-0018).
 */
export function schwaDropsBetween(before: Phoneme, sonorant: Phoneme): boolean {
  if (!SYLLABIFIABLE_SONORANTS.has(sonorant)) return false;
  const sound = bareSound(before);
  if (isVowelSound(sound)) return sonorant === VOWEL_ABSORBING_SONORANT && !UNABSORBING_VOWELS.has(sound);
  return !LIQUIDS.has(sound);
}

/**
 * Rule 2: the syllabic consonant. A reading ending in an unstressed schwa before
 * `L`, `N` or `M` gains a reading without the schwa: `gruel` is `G R UW1 AH0 L`
 * and `G R UW1 L`, the same word at two speech rates.
 *
 * It appends, so the reading the data asserts stays first: the rule can only
 * turn a rejection into an acceptance, and a Seed Word is still respelled as the
 * data reads it. `schwaDropsBetween` holds the limits on the sounds around the
 * schwa; these two are the reading's own (ADR-0010, appendix):
 *
 *   - Only `AH0`. A full vowel is not reducible (`crayon` is not `crane`), and
 *     `ER0` is already syllabic (`modern` must not become `M AA1 D N`).
 *   - Only at the end of the reading, which keeps the `-ate` guardrails out of
 *     reach (`chocolate`'s schwa sits mid-word).
 *
 * `UW2` still absorbs, so `spiritual` and its like stay off `cool` only because
 * the supplement writes their "oo" unstressed.
 */
const syllabicConsonant: AppendingRule = {
  name: "syllabic-consonant",
  variantsOf: syllabicVariantsOf,
};

function syllabicVariantsOf(reading: Pronunciation): Pronunciation[] {
  const [before, schwa, sonorant] = reading.slice(-3);
  if (before === undefined || schwa === undefined || sonorant === undefined) return [];
  if (bareSound(schwa) !== SCHWA || stressOf(schwa) !== 0) return [];
  if (!schwaDropsBetween(before, sonorant)) return [];

  const variant = [...reading.slice(0, -2), sonorant];
  return rhymeKeyOf(variant) === null ? [] : [variant];
}

/**
 * CMUdict's reduced vowels, when unstressed: the schwa, the reduced "ih" and the
 * r-coloured schwa. Every other unstressed vowel is a full vowel.
 */
const REDUCED_VOWELS = new Set([SCHWA, "IH", "ER"]);

/**
 * True for a coda of one lone `Z` or `D`: after a vowel that is the regular `-s`
 * or `-ed` on a vowel-final stem (`arrows`), not a closed syllable.
 */
function isLoneInflectionalCoda(coda: Pronunciation): boolean {
  return coda.length === 1 && (coda[0] === "Z" || coda[0] === "D");
}

/**
 * Rule 3: stress promotion. A reading whose last vowel is unstressed, full and
 * followed by a consonant gains a reading with that vowel at secondary stress:
 * `module` is `M AA1 JH UW0 L` and said "MODJ-ool". It is ADR-0001's own claim
 * (`impregnate` rhymes with `ate` on `EY2`), made for a digit the data wrote as
 * `0`. It appends, so no Submission it used to accept is refused.
 *
 * It judges the reading the source wrote: a vowel the syllabic consonant exposed
 * was never in a closed final syllable (`manual` must not rhyme with `cool`).
 *
 * Its limits were measured (ADR-0010, appendix):
 *
 *   - Never a word-final vowel, the reduction position: promoting one puts every
 *     `-y` word in one family. A minimum key length would be the wrong fix, since
 *     `high` / `buy` / `eye` is a real one-phoneme key.
 *   - Never a reduced vowel, which keeps `chocolate` off `ate`.
 *   - Never a coda of one lone `Z` or `D`, an inflection and not a closed
 *     syllable (`arrows` must not rhyme with `nose`). A lone `S` is promoted: it
 *     closes real syllables (`earpiece`, `invoice`). It refuses some real
 *     rhymes too (`thyroid` for `void`): a rule sees readings, never the word.
 */
const stressPromotion: AppendingRule = {
  name: "stress-promotion",
  givenReadingsOnly: true,
  variantsOf: promotedVariantsOf,
};

function promotedVariantsOf(reading: Pronunciation): Pronunciation[] {
  const vowelIndex = lastVowelIndex(reading);
  if (vowelIndex === null) return [];

  const vowel = reading[vowelIndex]!;
  if (!isVowel(vowel) || stressOf(vowel) !== 0) return [];
  if (REDUCED_VOWELS.has(bareSound(vowel))) return [];

  const coda = reading.slice(vowelIndex + 1);
  if (coda.length === 0) return [];
  if (isLoneInflectionalCoda(coda)) return [];

  const variant = [...reading];
  variant[vowelIndex] = withStress(vowel, 2);
  return [variant];
}

function lastVowelIndex(reading: Pronunciation): number | null {
  for (let i = reading.length - 1; i >= 0; i--) {
    if (isVowel(reading[i]!)) return i;
  }
  return null;
}

/** The weak "ih" a reading may carry after its Rhyme Key's stressed vowel. */
const WEAK_IH = "IH";

/**
 * Rule 4: after the stressed vowel that opens a reading's Rhyme Key, `IH0` is
 * read as `AH0`. The dictionary writes one weak vowel both ways (`facility`,
 * `utility`) and no listener can tell which (ADR-0011, amendment of 2026-10-07).
 *
 * It replaces, so the respelling shows one vowel and a word written both ways is
 * one Rhyme Key. A weak vowel before the stressed one is no part of a Rhyme and is
 * left alone.
 *
 * It is `scoringOnly`: a Weak Rhyme sees the weak vowel the dictionary wrote, so
 * `aspirin` for `win` is accepted and `muffin` is not (ADR-0020).
 */
const weakVowelMerge: ReplacingRule = {
  name: "weak-vowel-merge",
  scoringOnly: true,
  rewrite: mergeWeakVowels,
};

export function mergeWeakVowels(reading: Pronunciation): Pronunciation {
  const stressed = lastStressedIndex(reading);
  if (stressed === null) return reading;
  return reading.map((phoneme, i) =>
    i > stressed && bareSound(phoneme) === WEAK_IH && stressOf(phoneme) === 0
      ? withSound(phoneme, SCHWA)
      : phoneme,
  );
}

/** The two consonants General American says as one tap, and the one it is written as. */
const TAP_SPELLINGS = new Set(["T", "D"]);
const TAP = "D";
/** The vowel whose length is heard before t and d, so neither is tapped after it. */
const RAISED_GLIDE = "AY";
/** The weak vowels a syllabic n is written with. */
const SYLLABIC_N_VOWELS = new Set([SCHWA, WEAK_IH]);

/**
 * Rule 6: a t or d after a vowel or `r`, before a weak vowel, is one tap, read as
 * `D` (`latter` / `ladder`, `quarter` / `disorder`; ADR-0011, amendment of
 * 2026-10-16). Inside the Rhyme Key every vowel after the first is unstressed, so
 * a t or d at the end of a word or before a stressed vowel stays as written.
 *
 * Not after "eye", where many speakers keep `writer` and `rider` apart ("ow" is
 * tapped: `shouted` / `crowded`), and not before a syllabic n, said with a
 * glottal stop (`button` / `sudden`).
 *
 * It replaces, so `water` respells "WAH-dur". Not `scoringOnly`, harmlessly: the
 * tap opens the syllable after it, so it is never in the last-syllable rime a
 * Weak Rhyme compares.
 */
const tap: ReplacingRule = {
  name: "tap",
  rewrite: tapReading,
};

function tapReading(reading: Pronunciation): Pronunciation {
  const stressed = lastStressedIndex(reading);
  if (stressed === null) return reading;
  return reading.map((phoneme, i) => {
    if (i <= stressed || !TAP_SPELLINGS.has(phoneme)) return phoneme;
    const before = reading[i - 1]!;
    const after = reading[i + 1];
    if (!isVowel(before) && before !== RHOTIC) return phoneme;
    if (bareSound(before) === RAISED_GLIDE) return phoneme;
    if (after === undefined || !isVowel(after)) return phoneme;
    if (opensSyllabicN(reading, i + 1)) return phoneme;
    return TAP;
  });
}

/**
 * True if the weak vowel at `i` is the schwa of a syllabic n: an `AH0` or `IH0`
 * followed by `N` and then no vowel (`button`, `curtains`, `mutant`).
 */
function opensSyllabicN(reading: Pronunciation, i: number): boolean {
  if (!SYLLABIC_N_VOWELS.has(bareSound(reading[i]!))) return false;
  if (reading[i + 1] !== "N") return false;
  const next = reading[i + 2];
  return next === undefined || !isVowel(next);
}

/** The vowels that end in a glide, after which "er" and plain `r` are one sound. */
const GLIDING_VOWELS = new Set(["AY", "AW", "OY"]);
const WEAK_ER = "ER0";

/**
 * Rule 5: where "eye", "ow" or "oy" opens the Rhyme Key, "er" (`ER0`) and plain
 * `r` after it are read as each other, so `higher` rhymes with `expire` (ADR-0011,
 * amendment of 2026-10-07).
 *
 * It appends in both directions, which keeps the substitution property: the
 * `AY ER` and `AY R` families hold the same words. That holds only while both
 * directions act on the same words, so neither may skip an `r` or "er" that a
 * vowel follows (`fiery` and `expiry` each score for the other).
 */
const glideR: AppendingRule = {
  name: "glide-r",
  variantsOf: glideRVariantsOf,
};

function glideRVariantsOf(reading: Pronunciation): Pronunciation[] {
  const stressed = lastStressedIndex(reading);
  if (stressed === null) return [];
  if (!GLIDING_VOWELS.has(bareSound(reading[stressed]!))) return [];

  const next = reading[stressed + 1];
  let swapped: string;
  if (next === WEAK_ER) swapped = RHOTIC;
  else if (next === RHOTIC) swapped = WEAK_ER;
  else return [];

  const variant = [...reading];
  variant[stressed + 1] = swapped;
  return [variant];
}

/** The stressed vowels before `r` that are written the way the second of each pair is. */
const BEFORE_R_MERGES = new Map([
  ["IY", "IH"],
  ["EY", "EH"],
  ["UW", "UH"],
]);
/** The vowel that joins "eh" before `r` only when a vowel follows the `r`. */
const BEFORE_R_VOWEL_MERGES = new Map([["AE", "EH"]]);

/**
 * Rule 7: a stressed vowel before `r` is written one way. `IY`, `EY` and `UW`
 * become `IH`, `EH` and `UH`, and `AE` becomes `EH` only when a vowel follows the
 * `r`, so `car` and `care` stay apart (ADR-0011, amendment of 2026-10-26).
 *
 * It replaces, so `here` and `beer` respell alike. `cure` and `core` stay two
 * Puzzles: "uu" before r against "or" is split word by word in General American.
 * Not `scoringOnly`: the contrast is no more audible to a Weak Rhyme than to a Rhyme.
 */
const vowelBeforeR: ReplacingRule = {
  name: "vowel-before-r",
  rewrite: mergeVowelsBeforeR,
};

function mergeVowelsBeforeR(reading: Pronunciation): Pronunciation {
  return reading.map((phoneme, i) => {
    if (!isStressed(phoneme) || reading[i + 1] !== RHOTIC) return phoneme;
    const sound = bareSound(phoneme);
    const merged = BEFORE_R_MERGES.get(sound);
    if (merged !== undefined) return withSound(phoneme, merged);
    const after = reading[i + 2];
    const beforeVowel = BEFORE_R_VOWEL_MERGES.get(sound);
    if (beforeVowel !== undefined && after !== undefined && isVowel(after)) return withSound(phoneme, beforeVowel);
    return phoneme;
  });
}

/**
 * Every rule, in the order it runs. The number in a rule's docblock is the order
 * it was adopted, not this one.
 *
 *  1. `cotCaughtMerger`, first, so every later rule sees one low-back vowel.
 *  2. `syllabicConsonant`.
 *  3. `weakVowelMerge` and 4. `tap`, after the syllabic rule and before stress
 *     promotion. Both find the Rhyme Key by the stress digits, so run after it
 *     they would leave a promoted variant's weak vowels and t as written. The tap
 *     leaves a syllabic variant's t, which has no vowel after it (`metal`).
 *  5. `stressPromotion`.
 *  6. `vowelBeforeR`, after promotion, which can stress the vowel before `r`
 *     (`graybeard`'s `IY0 R D` becomes `IY2 R D`, and only then joins `beard`).
 *  7. `glideR`, last, because promotion can make the glide the Rhyme Key's
 *     opening vowel (`vampire`'s `AY0 R` becomes `AY2 R`, then gains `AY2 ER0`).
 *     Nothing is lost: promotion finds nothing to act on in its variants, and
 *     `vowelBeforeR` never touches the glides.
 */
const RULES: readonly NormalisationRule[] = [
  cotCaughtMerger,
  syllabicConsonant,
  weakVowelMerge,
  tap,
  stressPromotion,
  vowelBeforeR,
  glideR,
];

export const NORMALISATION_NAMES: readonly string[] = RULES.map((rule) => rule.name);

function normaliseReadings(
  readings: readonly Pronunciation[],
  rules: readonly NormalisationRule[] = RULES,
): { readings: Pronunciation[]; madeFrom: number[] } {
  let out: { reading: Pronunciation; source: number | null }[] = readings.map((reading) => ({ reading, source: null }));
  for (const rule of rules) {
    out = "rewrite" in rule
      ? out.map(({ reading, source }) => ({ reading: rule.rewrite(reading), source }))
      : [
          ...out,
          ...out.flatMap(({ reading, source }, place) =>
            rule.givenReadingsOnly && source !== null ? [] : rule.variantsOf(reading).map((variant) => ({ reading: variant, source: place })),
          ),
        ];
  }

  const placeOf = new Map<string, number>();
  const kept = out.filter(({ reading }) => {
    const spelling = reading.join(" ");
    if (placeOf.has(spelling)) return false;
    placeOf.set(spelling, placeOf.size);
    return true;
  });
  return {
    readings: kept.map(({ reading }) => reading),
    madeFrom: kept.flatMap(({ source }) => (source === null ? [] : [placeOf.get(out[source]!.reading.join(" "))!])),
  };
}

const UNMERGED_RULES = RULES.filter((rule) => !rule.scoringOnly);

function sameReadings(a: readonly Pronunciation[], b: readonly Pronunciation[]): boolean {
  return a.length === b.length && a.every((reading, i) => reading.join(" ") === b[i]!.join(" "));
}

export function applyNormalisation(target: NormalisationTarget): void {
  for (const [word, readings] of target.pronunciations) {
    const { readings: normalised, madeFrom } = normaliseReadings(readings);
    if (madeFrom.length > 0) target.appendedFrom?.set(word, madeFrom);
    if (target.unmergedReadings) {
      const unmerged = normaliseReadings(readings, UNMERGED_RULES).readings;
      if (!sameReadings(unmerged, normalised)) target.unmergedReadings.set(word, unmerged);
    }
    target.pronunciations.set(word, normalised);
  }
}
