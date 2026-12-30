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

const MIN_PREFIXED_BASE = 3;

/** The word list holds `ad`, `al` and `it`, so `read`, `real` and `unit` would pass on spelling alone. */
const SHORT_PREFIXED_BASES: ReadonlySet<string> = new Set(["do", "go"]);

function canTakePrefix(base: string): boolean {
  return base.length >= MIN_PREFIXED_BASE || SHORT_PREFIXED_BASES.has(base);
}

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
   */
  isDerived(word: string): boolean {
    return this.stemsOf(word).length > 0;
  }

  /** The words this one is a form of; none for a native word. */
  stemsOf(word: string): string[] {
    const w = word.trim().toLowerCase();
    const stems = new Set(this.#inflectionStems(w));
    for (const prefix of PREFIX_SPELLINGS) {
      if (!w.startsWith(prefix)) continue;
      const base = w.slice(prefix.length);
      if (!canTakePrefix(base)) continue;
      const baseStems = this.#source.hasWord(base) ? [base] : this.#inflectionStems(base);
      for (const stem of baseStems) stems.add(stem);
    }
    return [...stems];
  }

  #inflectionStems(form: string): string[] {
    return this.lemmaCandidates(form).filter((base) => base !== form && this.#source.hasWord(base));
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
