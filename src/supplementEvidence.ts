/**
 * What is true of one word against one target Rhyme Key, for ruling on it
 * (ADR-0009): wordhood, name status, its own readings, and only when it has none,
 * its relatives' readings and a composed one. It decides nothing.
 */

import { normaliseWord } from "./cmudict.ts";
import { Derivation, IndexDataSource } from "./derivation.ts";
import { inflectionalVariants } from "./inflections.ts";
import { applyNormalisation } from "./normalise.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";

/** One reading, alongside the Rhyme Key it yields (null if unstressed). */
export interface ReadingEvidence {
  phonemes: Pronunciation;
  key: RhymeKey | null;
}

/** An inflectional relative's readings, and whether any rhymes on the target. */
export interface RelativeEvidence {
  word: string;
  readings: ReadingEvidence[];
  rhymes: boolean;
}

/** Everything gathered for one supplied word against one target Rhyme Key. */
export interface WordEvidence {
  word: string;
  target: RhymeKey;
  isWord: boolean;
  isName: boolean;
  /** Its own CMUdict readings — the pronunciation-correction case, when non-empty. */
  direct: ReadingEvidence[];
  /** True if any direct reading's Rhyme Key already equals the target. */
  rhymesDirectly: boolean;
  /** Inflectional relatives CMUdict holds. Searched only when `direct` is empty: a word with a reading is a correction, not a derivation. */
  relatives: RelativeEvidence[];
  /** A reading composed from a compound split that reaches the target; null when none does, and never sought for a word with a reading. */
  composed: ComposedReading | null;
}

/** A word and one reading of it, the pair `data/supplement.dict` records a line at a time. */
export interface WordReading {
  word: string;
  phonemes: Pronunciation;
}

/** A composed reading with the parts it came from, so the proposal can be inspected. Its `key` is the target by construction. */
export interface ComposedReading {
  phonemes: Pronunciation;
  key: RhymeKey;
  head: WordReading;
  tail: WordReading;
}

/** The pinned inputs `gatherEvidence` reads against — one Rhyme Index's worth. */
export interface EvidenceContext {
  pronunciations: ReadonlyMap<string, Pronunciation[]>;
  words: ReadonlySet<string>;
  names: ReadonlySet<string>;
  derivation: Derivation;
}

/** The pinned inputs a context is assembled from, before Normalisation. */
export interface EvidenceInputs {
  pronunciations: Map<string, Pronunciation[]>;
  words: Set<string>;
  names: Set<string>;
}

/**
 * A context from inputs read off `data/`, normalised as the build normalises them,
 * so evidence here and a key from the built index share one phonology: raw `AO`
 * can never equal a merged target, and raw inputs lack the readings appending
 * rules add. It widens what is seen, never what is accepted (`verifyReading`
 * stays exact, ADR-0014). `pronunciations` is rewritten in place.
 */
export function evidenceContextFrom(inputs: EvidenceInputs): EvidenceContext {
  const { pronunciations, words, names } = inputs;
  applyNormalisation({ pronunciations });
  // Built last, so the derivation reads the normalised map and nothing
  // downstream can reach the readings Normalisation replaced.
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
 * The one accept-or-reject test for a proposed reading: its Rhyme Key must equal
 * the target. Author-blind, and the single such predicate (ADR-0014), so machine,
 * agent and human readings all pass through it. It checks only the tail of a
 * reading; a wrong head cannot change a verdict but would be heard in a Seed Word.
 */
export function verifyReading(phonemes: Pronunciation, target: RhymeKey): boolean {
  return rhymeKeyOf(phonemes) === target;
}

/** Every primary stress in a reading demoted to secondary. */
function demote(phonemes: Pronunciation): Pronunciation {
  return phonemes.map((phoneme) => phoneme.replace(/1$/, "2"));
}

/**
 * A reading for a word the sources do not read, from a head and a tail that have
 * readings, the tail taking secondary stress: the rule the hand-written
 * supplement entries follow (`airburst`). Every split and every reading of both
 * parts is tried, which cannot admit a wrong reading since acceptance is exact
 * equality. Null sends the word to the deferred queue. Not reading manufacture
 * (ADR-0014): one verified reading for one word the editor named.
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

/** Gather the pronunciation-correction/derivation evidence for `word` against `target`. */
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
