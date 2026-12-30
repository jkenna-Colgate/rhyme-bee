/**
 * Joins against the built day rather than the Corrected Day, so a word the editor has just demoted
 * is counted as covered and not offered back as missing.
 */

import { normaliseWord } from "../../../src/cmudict.ts";
import type { DemotionReason } from "../../../src/demotions.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import { respell } from "../../../src/respelling.ts";
import type { ComposedReading } from "../../../src/supplementEvidence.ts";
import type { DayReadout, DayWord } from "../../../scripts/editor/editorDay.ts";
import { isWord } from "./add.ts";
import type { AddOutcome } from "../../../scripts/editor/addOutcome.ts";
import type { EvidenceReply, WordFacts } from "./evidence.ts";

/**
 * Never spaces, so a phrase such as `hard hat` stays one entry to drop. A space-separated paste
 * therefore joins to nothing, which the view has to say.
 */
const SEPARATORS = /[\n\r,\t]+/;

const NOTHING_DEMOTED: ReadonlySet<string> = new Set<string>();

export interface WordWithoutReading {
  word: string;
  knownness: number | null;
  /**
   * Aimed at the day's Rhyme Key alone (ADR-0014), so non-null means verified and nothing left to
   * judge.
   */
  composed: ComposedReading | null;
}

/**
 * Never offered as an add: for a word that already reads, that would be a pronunciation correction.
 */
export type ReadsElsewhereWord = RespelledWord;

export type OmittedAnswer = RespelledWord;

export interface RespelledWord {
  word: string;
  readings: { respelling: string; key: RhymeKey | null }[];
}

/**
 * A name is here even when the word list holds it: the evidence applies no demotions, so an
 * undemoted name reads as having wordhood and is served as an Answer today. The cost is `bill` and
 * `mark`, which the editor leaves alone.
 */
export interface DemotableWord {
  word: string;
  /** The editor picks, since `data/names.txt` lists first names and is no ruling. */
  reason: DemotionReason;
  /**
   * True when the word list still holds it. A word without wordhood is already rejected, so a
   * demotion would be stale on arrival.
   */
  writes: boolean;
}

export interface PastedPiles {
  omittedAnswers: OmittedAnswer[];
  withoutReading: WordWithoutReading[];
  readsElsewhere: ReadsElsewhereWord[];
  demotable: DemotableWord[];
}

export interface PastedList {
  pasted: number;
  covered: number;
  /**
   * The pasted words the day holds in neither list, kept once the piles exist because a reply is
   * matched against it.
   */
  residue: string[];
  /**
   * The residue, then the day's Answers the paste omits, whose readings the readout does not carry.
   * Empty for a paste with no words, or every Answer would read as omitted by a list that does not
   * exist.
   */
  lookup: string[];
  /**
   * Null until the evidence arrives, never empty piles: "not looked up" and "nothing to act on" are
   * opposite facts about a day.
   */
  piles: PastedPiles | null;
}

export function joinPastedList(
  text: string,
  readout: DayReadout | null,
  evidence: EvidenceReply | null = null,
  demoted: ReadonlySet<string> = NOTHING_DEMOTED,
): PastedList {
  if (readout === null || readout.outcome !== "day") {
    return { pasted: 0, covered: 0, residue: [], lookup: [], piles: null };
  }

  const covered = new Set<string>();
  for (const entry of readout.answers) covered.add(normaliseWord(entry.word));
  for (const entry of readout.bonusWords) covered.add(normaliseWord(entry.word));

  let counted = 0;
  const listed = new Set<string>();
  const residue: string[] = [];
  for (const word of pastedWords(text)) {
    counted += 1;
    listed.add(word);
    if (!covered.has(word)) residue.push(word);
  }

  const omitted = counted === 0 ? [] : [...omissionsOf(readout.answers, listed, demoted)];

  return {
    pasted: counted,
    covered: counted - residue.length,
    residue,
    lookup: [...residue, ...omitted],
    piles: pilesOf(residue, omitted, readout.rhymeKey, evidence, demoted),
  };
}

/**
 * Never Bonus Words: a rhyme list omitting one is expected. Deduplicated, because the endpoint
 * refuses a request naming a word twice and two Answers can normalise alike.
 */
function* omissionsOf(
  answers: readonly DayWord[],
  listed: ReadonlySet<string>,
  demoted: ReadonlySet<string>,
): Generator<string> {
  const seen = new Set<string>();
  for (const entry of answers) {
    const word = normaliseWord(entry.word);
    if (listed.has(word) || demoted.has(word) || seen.has(word)) continue;
    seen.add(word);
    yield word;
  }
}

/**
 * Null when the evidence was gathered for another Rhyme Key, or does not answer about the whole
 * residue: a pile silently short of a word reads as a word considered and rejected.
 */
function pilesOf(
  residue: readonly string[],
  omitted: readonly string[],
  rhymeKey: RhymeKey,
  evidence: EvidenceReply | null,
  demoted: ReadonlySet<string>,
): PastedPiles | null {
  if (evidence === null || evidence.rhymeKey !== rhymeKey) return null;

  const facts = new Map<string, WordFacts>();
  for (const word of evidence.words) facts.set(word.word, word);
  if (!residue.every((word) => facts.has(word))) return null;

  const omittedAnswers: OmittedAnswer[] = [];
  const withoutReading: WordWithoutReading[] = [];
  const readsElsewhere: ReadsElsewhereWord[] = [];
  const demotable: DemotableWord[] = [];

  for (const word of residue) {
    // Skipped here, not cut from the residue, or the reply would fail the whole-residue check
    // above.
    if (demoted.has(word)) continue;

    const known = facts.get(word) as WordFacts;

    if (!known.isWord || known.isName) {
      demotable.push({
        word,
        reason: known.isName ? "proper-noun" : "not-a-known-word",
        writes: known.isWord,
      });
      continue;
    }

    if (known.direct.length > 0) {
      readsElsewhere.push({ word, readings: respellings(known) });
      continue;
    }

    // `verifyReading` already holds a composed reading to its target; checked here anyway, since a
    // word resolvable off the day's key is ADR-0014's failure.
    const composed = known.composed?.key === rhymeKey ? known.composed : null;
    withoutReading.push({ word, knownness: known.knownness, composed });
  }

  // Skipped, not refused: this pile is read-only, and refusing the actionable piles over it would
  // cost more.
  for (const word of omitted) {
    const known = facts.get(word);
    if (known === undefined) continue;
    omittedAnswers.push({ word, readings: respellings(known) });
  }

  return {
    omittedAnswers,
    withoutReading: byKnownness(withoutReading),
    readsElsewhere,
    demotable,
  };
}

function respellings(known: WordFacts): RespelledWord["readings"] {
  return known.direct.map((reading) => ({
    respelling: respell(reading.phonemes),
    key: reading.key,
  }));
}

/**
 * Last is a branch, not a sentinel: prevalence runs negative, so no constant sorts below every
 * measured word.
 */
function byKnownness(words: readonly WordWithoutReading[]): WordWithoutReading[] {
  return [...words].sort((a, b) => {
    if (a.knownness === null) return b.knownness === null ? 0 : 1;
    if (b.knownness === null) return -1;
    return b.knownness - a.knownness;
  });
}

/**
 * Phrases, hyphenated entries, affix fragments and stray marks are dropped silently as page noise.
 */
function* pastedWords(text: string): Generator<string> {
  const seen = new Set<string>();
  for (const entry of text.split(SEPARATORS)) {
    const word = normaliseWord(entry);
    if (!isWord(word)) continue;
    if (seen.has(word)) continue;
    seen.add(word);
    yield word;
  }
}

export interface AcceptBatch {
  words: string[];
  composes: number;
}

/**
 * Held back is only a reading sourced and refused, which would be asked again and refused again
 * with nobody looking.
 */
export function pileToAccept(
  pile: readonly WordWithoutReading[],
  refused: ReadonlyMap<string, string>,
): AcceptBatch {
  const carried = pile.filter((entry) => !refused.has(entry.word));
  return {
    words: carried.map((entry) => entry.word),
    composes: carried.filter((entry) => entry.composed !== null).length,
  };
}

/** `agent-unavailable` is no refusal: nothing was proposed, so the word is simply asked again. */
export function refusedReadings(
  outcome: AddOutcome | null,
  rhymeKey: RhymeKey,
): Map<string, string> {
  const refused = new Map<string, string>();
  if (outcome === null || outcome.target !== rhymeKey) return refused;

  for (const word of outcome.words) {
    if (word.outcome !== "deferred") continue;
    if (word.reason !== "agent-reading-failed-verification") continue;
    if (word.proposed === null) continue;
    refused.set(word.word, respell(word.proposed));
  }
  return refused;
}

/**
 * Accumulated, because one outcome at a time would let a refused word walk back into the next bulk
 * batch. A word written against another key keeps this key's refusal.
 */
export function mergeRefusals(
  held: ReadonlyMap<string, string>,
  outcome: AddOutcome | null,
  rhymeKey: RhymeKey,
): Map<string, string> {
  const merged = new Map(held);
  if (outcome === null || outcome.target !== rhymeKey) return merged;

  for (const word of outcome.words) {
    if (word.outcome === "written") merged.delete(word.word);
  }
  for (const [word, proposed] of refusedReadings(outcome, rhymeKey)) {
    merged.set(word, proposed);
  }
  return merged;
}
