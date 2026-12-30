import { normaliseWord } from "./cmudict.ts";
import { Derivation, IndexDataSource } from "./derivation.ts";
import { inflectionalVariants } from "./inflections.ts";
import { applyNormalisation } from "./normalise.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";

/** `key` is null for a reading with no stress. */
export interface ReadingEvidence {
  phonemes: Pronunciation;
  key: RhymeKey | null;
}

export interface RelativeEvidence {
  word: string;
  readings: ReadingEvidence[];
  rhymes: boolean;
}

export interface WordEvidence {
  word: string;
  target: RhymeKey;
  isWord: boolean;
  isName: boolean;
  direct: ReadingEvidence[];
  rhymesDirectly: boolean;
  /** Searched only when `direct` is empty: a word with a reading is a correction, not a derivation. */
  relatives: RelativeEvidence[];
  composed: ComposedReading | null;
}

export interface WordReading {
  word: string;
  phonemes: Pronunciation;
}

export interface ComposedReading {
  phonemes: Pronunciation;
  key: RhymeKey;
  head: WordReading;
  tail: WordReading;
}

export interface EvidenceContext {
  pronunciations: ReadonlyMap<string, Pronunciation[]>;
  words: ReadonlySet<string>;
  names: ReadonlySet<string>;
  derivation: Derivation;
}

export interface EvidenceInputs {
  pronunciations: Map<string, Pronunciation[]>;
  words: Set<string>;
  names: Set<string>;
}

/**
 * Normalised as the build normalises, so evidence here and a key from the built index share one
 * phonology: raw `AO` can never equal a merged target. `pronunciations` is rewritten in place.
 */
export function evidenceContextFrom(inputs: EvidenceInputs): EvidenceContext {
  const { pronunciations, words, names } = inputs;
  applyNormalisation({ pronunciations });
  // Built last, so the derivation reads the normalised map.
  const derivation = new Derivation(new IndexDataSource({ words, pronunciations }));
  return { pronunciations, words, names, derivation };
}

function readingsOf(word: string, pronunciations: ReadonlyMap<string, Pronunciation[]>): ReadingEvidence[] {
  const prons = pronunciations.get(word) ?? [];
  return prons.map((phonemes) => ({ phonemes, key: rhymeKeyOf(phonemes) }));
}

function rhymesOnTarget(readings: ReadingEvidence[], target: RhymeKey): boolean {
  return readings.some((r) => r.key === target);
}

/**
 * The single accept test for a proposed reading, whoever wrote it (ADR-0014). It checks only the tail;
 * a wrong head cannot change a verdict but would be heard in a Seed Word.
 */
export function verifyReading(phonemes: Pronunciation, target: RhymeKey): boolean {
  return rhymeKeyOf(phonemes) === target;
}

function demote(phonemes: Pronunciation): Pronunciation {
  return phonemes.map((phoneme) => phoneme.replace(/1$/, "2"));
}

/**
 * The tail takes secondary stress, as in the hand-written supplement entries (`airburst`). Only for a
 * word and a key the editor named: aimed at every scheduled key, 62% of what it accepted was wrong
 * (ADR-0014).
 */
export function composeReading(
  word: string,
  target: RhymeKey,
  ctx: EvidenceContext,
): ComposedReading | null {
  const w = normaliseWord(word);
  for (let i = 1; i < w.length; i++) {
    const headWord = w.slice(0, i);
    const tailWord = w.slice(i);
    for (const head of ctx.pronunciations.get(headWord) ?? []) {
      for (const tail of ctx.pronunciations.get(tailWord) ?? []) {
        const phonemes = [...head, ...demote(tail)];
        if (!verifyReading(phonemes, target)) continue;
        return {
          phonemes,
          key: target,
          head: { word: headWord, phonemes: head },
          tail: { word: tailWord, phonemes: tail },
        };
      }
    }
  }
  return null;
}

export function gatherEvidence(word: string, target: RhymeKey, ctx: EvidenceContext): WordEvidence {
  const w = normaliseWord(word);
  const direct = readingsOf(w, ctx.pronunciations);

  const relatives: RelativeEvidence[] = direct.length > 0
    ? []
    : inflectionalVariants(w, ctx.derivation)
        .filter((v) => ctx.pronunciations.has(v))
        .map((v) => {
          const readings = readingsOf(v, ctx.pronunciations);
          return { word: v, readings, rhymes: rhymesOnTarget(readings, target) };
        });

  return {
    word: w,
    target,
    isWord: ctx.words.has(w),
    isName: ctx.names.has(w),
    direct,
    rhymesDirectly: rhymesOnTarget(direct, target),
    relatives,
    // Only for a word with no reading: overriding a wrong upstream reading by
    // machine is a bigger claim than filling a gap, and stays a hand edit.
    composed: direct.length > 0 ? null : composeReading(w, target, ctx),
  };
}
