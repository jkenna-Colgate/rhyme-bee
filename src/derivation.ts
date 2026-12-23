/**
 * Derivation: is a word derived, and what lemmas could it reduce to (ADR-0008)?
 * Both ask wordhood and readings of the same Rhyme Index, so the pair comes as one
 * `Derivation` object and cannot be assembled from two sources.
 */

import { PREFIX_SPELLINGS } from "./affixes.ts";
import { normaliseWord } from "./cmudict.ts";
import { lemmaCandidates } from "./lemmatise.ts";
import type { Pronunciation } from "./phonology.ts";

/** Implemented by the index's adapter and by test doubles, never by two loose functions at a call site. */
export interface DerivationSource {
  /** True if the surface form is in the wordhood word list (names excluded). */
  hasWord(word: string): boolean;
  /** The readings of a surface form, empty if it has none. */
  readingsOf(word: string): Pronunciation[];
}

/** Both lookups off one object, for the index and for scripts holding the pinned inputs before an index exists. */
export class IndexDataSource implements DerivationSource {
  readonly #words: ReadonlySet<string>;
  readonly #pronunciations: ReadonlyMap<string, Pronunciation[]>;

  constructor(data: {
    words: ReadonlySet<string>;
    pronunciations: ReadonlyMap<string, Pronunciation[]>;
  }) {
    this.#words = data.words;
    this.#pronunciations = data.pronunciations;
  }

  hasWord(word: string): boolean {
    return this.#words.has(normaliseWord(word));
  }

  readingsOf(word: string): Pronunciation[] {
    return this.#pronunciations.get(normaliseWord(word)) ?? [];
  }
}

/** The phonemes a regular plural or third-person `-s` is realised as. */
const S_SUFFIX_PHONEMES = new Set(["S", "Z"]);

/** The base of a three-letter `-s` form (`up` for `ups`). Two-letter forms have none: that is where the word list's junk lives. */
function shortSFormBase(w: string): string | null {
  if (w.length !== 3) return null;
  if (!w.endsWith("s") || w.endsWith("ss")) return null;
  return w.slice(0, -1);
}

/**
 * The coverage stage's own prefixes: a prefix that gives a word a reading but that
 * this detector did not know would score the word as native and let a Shadow Key
 * stand as a Seed. The minimum stem length is not shared, since recognising `redo`
 * is safe where inventing a two-letter stem's reading is not.
 */
const DERIVATIONAL_PREFIXES = PREFIX_SPELLINGS;

export class Derivation {
  readonly #source: DerivationSource;

  constructor(source: DerivationSource) {
    this.#source = source;
  }

  /**
   * `lemmaCandidates`, plus a three-letter `-s` form's base when the sound agrees:
   * the form's reading must be the base's plus a final S or Z (`ups` is `up` +
   * `S`; `has` is not `ha` + `Z`). Spelling alone admits junk bases, and no
   * knownness floor separates `els` from `has`. Known misses, left alone because
   * no outcome changes: `was` and `yes` read as inflections of `wa` and `ye`.
   */
  lemmaCandidates(word: string): string[] {
    const w = word.trim().toLowerCase();
    const candidates = lemmaCandidates(w);
    const base = shortSFormBase(w);
    if (base === null || !this.#soundsInflected(w, base)) return candidates;
    // Last, because the surface form is still consulted first: `was` is in the
    // prevalence norms and keeps its own knownness, whatever `wa` scores.
    return [...new Set([...candidates, base])];
  }

  /**
   * A regular inflection or a common-prefix form of a dictionary word (ADR-0008);
   * anything else is native. Both passes are needed, or `unaided` passes as
   * native. A prefix counts only on a real base, so the `re` in `read` does not.
   */
  isDerived(word: string): boolean {
    const w = word.trim().toLowerCase();
    if (this.#isInflection(w)) return true;
    for (const prefix of DERIVATIONAL_PREFIXES) {
      if (!w.startsWith(prefix)) continue;
      const base = w.slice(prefix.length);
      if (base.length < 2) continue;
      if (this.#source.hasWord(base) || this.#isInflection(base)) return true;
    }
    return false;
  }

  /** An inflection of some other dictionary word; a word that is its own only candidate is not one. */
  #isInflection(word: string): boolean {
    return this.lemmaCandidates(word)
      .some((base) => base !== word && this.#source.hasWord(base));
  }

  /** True if a reading of `form` is exactly a reading of `base` plus S or Z. */
  #soundsInflected(form: string, base: string): boolean {
    const baseReadings = this.#source.readingsOf(base);
    if (baseReadings.length === 0) return false;
    for (const reading of this.#source.readingsOf(form)) {
      if (!S_SUFFIX_PHONEMES.has(reading[reading.length - 1] ?? "")) continue;
      const stem = reading.slice(0, -1);
      for (const baseReading of baseReadings) {
        if (baseReading.length !== stem.length) continue;
        if (baseReading.every((phoneme, i) => phoneme === stem[i])) return true;
      }
    }
    return false;
  }
}
