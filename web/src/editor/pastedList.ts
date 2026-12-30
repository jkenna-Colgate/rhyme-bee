/**
 * The join: a pasted third-party rhyme list held against the day's Puzzle.
 * Everything the day covers collapses to a count, and the residue, the words
 * the day may be missing, splits on wordhood and is ordered by knownness
 * (ADR-0003, ADR-0015). A pasted word is a nomination, never a verdict. The
 * facts arrive from the evidence endpoint, so this stays pure. It joins against
 * the built day rather than the Corrected Day, so a word the editor has just
 * demoted is counted as covered and not offered back as missing.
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
 * Entries are separated by newlines, commas and tabs, never spaces, so a phrase
 * such as `hard hat` stays one entry to drop. A space-separated paste therefore
 * joins to nothing, which the view has to say.
 */
const SEPARATORS = /[\n\r,\t]+/;

/** One empty value, the default when a caller has no demotion list. */
const NOTHING_DEMOTED: ReadonlySet<string> = new Set<string>();

/** A word the day is missing a reading for: the main pile, and the only one anything is added from. */
export interface WordWithoutReading {
  word: string;
  /** Its prevalence row, or null when it has none. It orders only; a null sorts last. */
  knownness: number | null;
  /**
   * A reading composed from a compound split that lands on the day's Rhyme Key,
   * or null. Aimed at the day's key alone, never a set (ADR-0014), so non-null
   * means verified and nothing left to judge.
   */
  composed: ComposedReading | null;
}

/**
 * A word that reads on some key other than the day's. Not in the main pile: an
 * add for a word that already reads would be a pronunciation correction.
 */
export type ReadsElsewhereWord = RespelledWord;

/**
 * A day Answer the pasted list leaves out, read-only and framed neutrally. Not
 * a `...Word` like its neighbours, because membership belongs to the word and
 * the paste together, not to the word. Respelled here because `DayWord` carries
 * no pronunciation.
 */
export type OmittedAnswer = RespelledWord;

/** A word and our own readings of it, respelled, alongside the key each lands on. */
export interface RespelledWord {
  word: string;
  readings: { respelling: string; key: RhymeKey | null }[];
}

/**
 * A pasted word that is not a word of the game, and the rejection a player
 * would receive. A name is here even when the word list holds it: the evidence
 * applies no demotions, so an undemoted name reads as having wordhood and is
 * served as an Answer today. The cost is `bill` and `mark`, which the editor
 * leaves alone.
 */
export interface DemotableWord {
  word: string;
  /**
   * `proper-noun` when the word is in `data/names.txt`, `not-a-known-word`
   * otherwise: what the player is told on a row that writes, and only a label on
   * one that does not. The editor picks, since `data/names.txt` lists first names
   * and is no ruling.
   */
  reason: DemotionReason;
  /**
   * Whether demoting it would change what the engine does: true when the word
   * list still holds it. A word without wordhood is already rejected, so a
   * demotion would be stale on arrival and nothing is written for it.
   */
  writes: boolean;
}

/** The residue, split on wordhood. Null until the evidence for it has arrived. */
export interface PastedPiles {
  /** Day Answers the paste omits. Read-only, shown first, and usually empty. */
  omittedAnswers: OmittedAnswer[];
  /** Has wordhood, no reading. The main pile, ordered by knownness descending. */
  withoutReading: WordWithoutReading[];
  /** Has wordhood and reads, but not on the day's key. Read-only. */
  readsElsewhere: ReadsElsewhereWord[];
  /** Names and non-words, offered as demotions or dismissals. */
  demotable: DemotableWord[];
}

/** A paste, held against one day. */
export interface PastedList {
  /** How many distinct words the paste held, once the noise was dropped. */
  pasted: number;
  /** How many of those the day already covers, as Answers or as Bonus Words. */
  covered: number;
  /**
   * The pasted words the day holds in neither list, in pasted order. Kept once
   * the piles exist, because a reply is matched against it to tell whether the
   * facts on screen are still about what is on screen.
   */
  residue: string[];
  /**
   * What one lookup asks about: the residue, then the day's Answers the paste
   * omits, whose readings the readout does not carry. Empty for a paste with no
   * words, or every Answer would read as omitted by a list that does not exist.
   */
  lookup: string[];
  /**
   * The residue split on wordhood, or null when no evidence for it has arrived.
   * Null, not empty piles: "not looked up" and "nothing to act on" are opposite
   * facts about a day.
   */
  piles: PastedPiles | null;
}

/**
 * Join a pasted rhyme list against the day on screen. Total, never null. A
 * readout that is not a scheduled day joins to nothing, rather than claiming a
 * day with no Answers is missing every pasted word.
 */
export function joinPastedList(
  text: string,
  readout: DayReadout | null,
  evidence: EvidenceReply | null = null,
  demoted: ReadonlySet<string> = NOTHING_DEMOTED,
): PastedList {
  if (readout === null || readout.outcome !== "day") {
    return { pasted: 0, covered: 0, residue: [], lookup: [], piles: null };
  }

  // Both sides go through `normaliseWord`, so the match never turns on casing.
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
 * The day's Answers the paste leaves out, in the readout's order. Never Bonus
 * Words: a rhyme list omitting one is expected. A demoted word is left out, as
 * it is counted covered above: both keep the editor from being re-offered a
 * word just refused. Deduplicated, because the endpoint refuses a request
 * naming a word twice and two Answers can normalise alike.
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
 * Split the residue on wordhood, or null when the evidence is refused whole:
 * when it was gathered for another Rhyme Key (ADR-0014), or does not answer
 * about the whole residue, since a pile silently short of a word reads as a
 * word considered and rejected. That is why the caller needs no staleness rule.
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
    // A word the game no longer holds, demoted or dismissed, is in no pile,
    // which is what makes a Dismissal stick. Skipped here, not cut from the
    // residue, or the reply would fail the whole-residue check above.
    if (demoted.has(word)) continue;

    // Non-null: the check above refused any reply missing a residue word.
    const known = facts.get(word) as WordFacts;

    if (!known.isWord || known.isName) {
      demotable.push({
        word,
        reason: known.isName ? "proper-noun" : "not-a-known-word",
        // Wordhood decides the write: a name the word list holds is served
        // today, and a word it lacks is already refused.
        writes: known.isWord,
      });
      continue;
    }

    if (known.direct.length > 0) {
      readsElsewhere.push({ word, readings: respellings(known) });
      continue;
    }

    // `verifyReading` already holds a composed reading to its target; checked
    // here anyway, since a word resolvable off the day's key is ADR-0014's failure.
    const composed = known.composed?.key === rhymeKey ? known.composed : null;
    withoutReading.push({ word, knownness: known.knownness, composed });
  }

  // An omitted Answer missing from the reply is skipped, not refused: this pile
  // is read-only, and refusing the actionable piles over it would cost more.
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

/** Every reading, respelled with its key: which one lands on the day's key is what the row is read for. */
function respellings(known: WordFacts): RespelledWord["readings"] {
  return known.direct.map((reading) => ({
    respelling: respell(reading.phonemes),
    key: reading.key,
  }));
}

/**
 * The main pile, best known first; a word with no prevalence row sorts last
 * rather than out. Last is a branch, not a sentinel: prevalence runs negative,
 * so no constant sorts below every measured word. Ties keep the pasted order.
 */
function byKnownness(words: readonly WordWithoutReading[]): WordWithoutReading[] {
  return [...words].sort((a, b) => {
    if (a.knownness === null) return b.knownness === null ? 0 : 1;
    if (b.knownness === null) return -1;
    return b.knownness - a.knownness;
  });
}

/**
 * The distinct words a paste holds, in first-seen order. Phrases, hyphenated
 * entries, affix fragments and stray marks are dropped silently as page noise.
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

/**
 * What one accept-all carries, and how many compose without an agent. Counted
 * here, after the hold-back, because the sentence under the button is about the
 * words in the request.
 */
export interface AcceptBatch {
  /** The words the request carries, in the pile's own order. */
  words: string[];
  /** How many of those a compound split reaches, so no agent is asked for them. */
  composes: number;
}

/**
 * The main pile for one accept, in one request, since each Submit is an append,
 * a rebuild and a re-read. Composing and non-composing words go together; the
 * add route tells them apart. Held back is only a reading sourced and refused,
 * which would be asked again and refused again with nobody looking.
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

/**
 * The readings an add sourced for this key and could not use, respelled. An
 * outcome aimed at another key is ignored: a Candidate's batch is often aimed
 * away from the day. `agent-unavailable` is not here, since nothing was
 * proposed, so the word is simply asked again.
 */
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
 * Every refusal still standing for this Rhyme Key: those held, plus what this
 * outcome refused, less what it has since written. Accumulated, because one
 * outcome on the hook at a time would let a refused word walk back into the
 * next bulk batch. A word written against another key keeps this key's refusal.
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
  // After the clearing, so a word both written and refused, which one batch
  // cannot produce but the wire shape allows, reads as refused.
  for (const [word, proposed] of refusedReadings(outcome, rhymeKey)) {
    merged.set(word, proposed);
  }
  return merged;
}
