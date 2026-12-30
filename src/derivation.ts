import { PREFIX_SPELLINGS } from "./affixes.ts";
import { normaliseWord } from "./cmudict.ts";
import { lemmaCandidates } from "./lemmatise.ts";
import type { Pronunciation } from "./phonology.ts";

/** Wordhood and readings come from one object, so the two cannot be read from different sources. */
export interface DerivationSource {
  hasWord(word: string): boolean;
  readingsOf(word: string): Pronunciation[];
}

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
 * Shared with coverage derivation (see `PREFIXES`), but not its minimum stem
 * length: two letters are enough here, so that `redo` is derived from `do`. That
 * lets in false bases too (see `isDerived`).
 */
const DERIVATIONAL_PREFIXES = PREFIX_SPELLINGS;

export class Derivation {
  readonly #source: DerivationSource;

  constructor(source: DerivationSource) {
    this.#source = source;
  }

  /**
   * `lemmaCandidates`, plus a three-letter `-s` form's base when the sound agrees
   * (`ups` is `up` + `S`; `has` is not `ha` + `Z`). Spelling alone admits junk
   * bases, and no knownness floor separates `els` from `has`. Known misses, left
   * alone because no outcome changes: `was` and `yes` read as inflections of `wa`
   * and `ye`.
   */
  lemmaCandidates(word: string): string[] {
    const w = word.trim().toLowerCase();
    const candidates = lemmaCandidates(w);
    const base = shortSFormBase(w);
    if (base === null || !this.#soundsInflected(w, base)) return candidates;
    // Last, because the surface form is still consulted first: `was` is in the prevalence norms and keeps
    // its own knownness.
    return [...new Set([...candidates, base])];
  }

  /**
   * Derived is a regular inflection or a common-prefix form of a dictionary word;
   * anything else is native (ADR-0008). Both passes are needed, or `unaided` passes
   * as native.
   *
   * Known fault: a prefix is matched by spelling alone, and the word list holds
   * `ad`, `al` and `it`, so `read`, `real` and `unit` count as derived.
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

  #isInflection(word: string): boolean {
    return this.lemmaCandidates(word)
      .some((base) => base !== word && this.#source.hasWord(base));
  }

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
