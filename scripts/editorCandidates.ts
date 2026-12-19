/**
 * The Candidate Queue as a value: every outstanding Candidate grouped by Rhyme
 * Key, each group carrying the scheduled day for that key, and every Candidate
 * carrying a derived state. The endpoint and the view decide nothing. Opens no
 * file; the evidence context arrives as an argument.
 *
 * Resolution is derived, never stored: a fix landing anywhere in the build
 * clears a Candidate the next time this runs. An Appeal says the word should
 * have been an Answer, so a word that only rhymes, as a Bonus Word does, is not
 * resolved.
 *
 * The group is the Rhyme Key, not the Seed Word or the day: Candidates raised
 * from two Seed Words on one key are one family (`docked` in Free Play and
 * `shellshocked` on a day share `AA K T`), and a key the schedule holds no day
 * for still stands as a group. The day panel filters this readout.
 */

import { declineKey, declinedPairs, type Decline } from "../src/declines.ts";
import type { DemotionReason } from "../src/demotions.ts";
import { phonemesOf, readingReachesKey } from "../src/judge.ts";
import { ruledPairs, rulingKey, type JudgeRulingRecord } from "../src/judgeLanding.ts";
import { applyNormalisation } from "../src/normalise.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../src/phonology.ts";
import { applyUnconfirmedRhymes, type UnconfirmedRhyme } from "../src/unconfirmedRhymes.ts";
import { nextDateOf, type Schedule, type ScheduleDay, type Weekday } from "../src/schedule.ts";
import type { SupplementCandidate } from "../src/supplementCandidate.ts";
import {
  gatherEvidence,
  type ComposedReading,
  type EvidenceContext,
  type ReadingEvidence,
  type RelativeEvidence,
} from "../src/supplementEvidence.ts";
import {
  readDeferredSection,
  type DeferredRecord,
  type DeferredSection,
} from "./editorDeferred.ts";

/**
 * Whether a word is an Answer today has every standing Tier verdict applied
 * (`standingTierOf`), so a verdict written in the pass resolves a Candidate
 * before the next build.
 */
export interface CandidateQueueContext extends EvidenceContext {
  isAnswer: (word: string) => boolean;
  /** The editor's calendar date, from which each group's next day is found. */
  today: string;
}

/** What every Candidate carries, whatever state it is in. */
export interface CandidateIdentity {
  /** The word as the engine reads it: normalised, as it is captured. */
  word: string;
  /** The captured record, unaltered: the six fields and nothing added to them. */
  candidate: SupplementCandidate;
  /** The Judge's ruling on this word and Rhyme Key, or null when it has not ruled. */
  judged: JudgeRulingRecord | null;
}

/**
 * One Candidate with its state derived. Each case carries only the evidence it
 * turns on, as `AddOutcome` does.
 *
 * - **resolved**: an Answer on this key today. Nothing to do.
 * - **declined**: a standing Decline names this word and key.
 * - **needs-tier**: rhymes here as a Bonus Word; wants a Tier verdict.
 * - **is-a-name**: in the names data; wants a Demotion, not a reading.
 * - **suggested-demotion**: the Judge found it a name or not a word, so it landed nothing.
 * - **unconfirmed-rhyme**: a standing Unconfirmed Rhyme; wants a confirm or a
 *   Decline, and the day's list leaves the line out so the pair shows once.
 * - **needs-correction**: the engine's own reading misses the target.
 * - **addable**: the engine has no reading it can accept.
 */
export type ReadCandidate =
  | (CandidateIdentity & { state: "resolved"; readings: ReadingEvidence[] })
  | (CandidateIdentity & { state: "declined" })
  | (CandidateIdentity & { state: "needs-tier"; readings: ReadingEvidence[] })
  | (CandidateIdentity & { state: "is-a-name" })
  | (CandidateIdentity & {
      state: "suggested-demotion";
      /** The Demotion the Judge's answer suggests: a name is a Proper Noun, a non-word is not a known word. */
      reason: DemotionReason;
    })
  | (CandidateIdentity & {
      state: "unconfirmed-rhyme";
      /** The standing line on this word and key, with what a Confirm offers. */
      listed: ReadUnconfirmedRhyme;
    })
  | (CandidateIdentity & { state: "needs-correction"; readings: ReadingEvidence[] })
  | (CandidateIdentity & {
      state: "addable";
      /**
       * Empty for the ordinary add. Non-empty only where the word reads on the
       * target but lacks wordhood, which only the supplement can grant (ADR-0009).
       */
      readings: ReadingEvidence[];
      /** Inflectional relatives a derived reading could be built from. */
      relatives: RelativeEvidence[];
      /** A reading composed from a compound split, when one reaches the target. */
      composed: ComposedReading | null;
    });

/** The closed set of states, as names. */
export type CandidateState = ReadCandidate["state"];

/**
 * The two states that need no ruling. A settled Candidate is counted rather than
 * filtered out, so a fully judged group reads as done instead of vanishing.
 */
const SETTLED: ReadonlySet<CandidateState> = new Set<CandidateState>(["resolved", "declined"]);

/** True when a Candidate still wants a ruling from the editor. */
export function isOutstanding(candidate: ReadCandidate): boolean {
  return !SETTLED.has(candidate.state);
}

/**
 * Not a `ScheduleDay`: the answer count and Difficulty are the day readout's to
 * report, and a second copy here could disagree.
 */
export interface CandidateDay {
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  weekday: Weekday;
  /** 1-based, for reading the schedule rather than for any behaviour. */
  week: number;
  seed: string;
}

/** Every Candidate aimed at one Rhyme Key, and the day that key belongs to. */
export interface CandidateGroup {
  rhymeKey: RhymeKey;
  /** `null` is common: an Appeal raised in Free Play carries a Seed Word the schedule never had. */
  day: CandidateDay | null;
  /** In first-seen order. More than one is two Puzzles' players Appealing into one family. */
  seedWords: string[];
  candidates: ReadCandidate[];
  /** How many of them still want a ruling. */
  outstanding: number;
}

/** The whole queue, read. */
export interface CandidateQueueReadout {
  groups: CandidateGroup[];
  /** Every Candidate on the queue, settled ones included. */
  total: number;
  /** How many across every group still want a ruling. */
  outstanding: number;
  /**
   * The newest Candidate's timestamp, or `null`. The R2 pull is a CLI step, so a
   * list that is stale because nobody pulled must look stale rather than empty.
   */
  newest: string | null;
  /** The queue's second section: readings the add path asked an agent for and did not get. */
  deferred: DeferredSection;
  /** Every standing Unconfirmed Rhyme. Here, not on the day readout, which the day view narrows to its key. */
  unconfirmedRhymes: ReadUnconfirmedRhyme[];
}

/** What the Judge left for the Editor's Pass: its rulings, the Unconfirmed Rhyme list, and the Demotions that overrule a line. */
export interface JudgeLeftovers {
  rulings: readonly JudgeRulingRecord[];
  /** `data/unconfirmed-rhymes.txt` as text. */
  unconfirmed: string;
  demotedWords: ReadonlySet<string>;
}

const NOTHING_FROM_THE_JUDGE: JudgeLeftovers = { rulings: [], unconfirmed: "", demotedWords: new Set() };

/** The Judge's reading of a listed word, read as the build reads a reading. */
export interface JudgeProposal {
  /** As the Judge wrote it, which is what a Confirm writes to the supplement. */
  phonemes: Pronunciation;
  /** Its Rhyme Key after Normalisation: the line's own when it reaches it. */
  key: RhymeKey | null;
  reaches: boolean;
}

/**
 * One standing Unconfirmed Rhyme. Confirming it is an ordinary add or correction
 * (`confirmGesture`, `web/src/editor/judgeRuling.ts`); declining it is an
 * ordinary Decline, which also takes the line off the list.
 */
export interface ReadUnconfirmedRhyme {
  line: UnconfirmedRhyme;
  /** The ruling that wrote the line, or null for a line the record does not hold. */
  judged: JudgeRulingRecord | null;
  /** The engine's readings of the word today, the "before" of a Confirm. Empty for a Missing Reading. */
  readings: ReadingEvidence[];
  /** The Judge's reading, ready to confirm, or null when there is none to offer. */
  proposal: JudgeProposal | null;
}

/**
 * Takes the evidence context rather than the index because each Candidate's
 * question is exactly `gatherEvidence`'s, under the same Normalisation the build
 * applies, so a Rhyme Key computed here and one from the artifact agree. The
 * deferred section is derived against the same `ctx`, so a word cannot be
 * answered in one section and outstanding in the other.
 */
export function readCandidateQueue(
  candidates: readonly SupplementCandidate[],
  schedule: Schedule,
  declines: readonly Decline[],
  ctx: CandidateQueueContext,
  deferred: readonly DeferredRecord[] = [],
  judge: JudgeLeftovers = NOTHING_FROM_THE_JUDGE,
): CandidateQueueReadout {
  const declined = declinedPairs(declines);
  const ruled = ruledPairs(judge.rulings);
  const dayFor = daysByRhymeKey(schedule, ctx.today);
  // Read before the Candidates rather than beside them, because a Candidate on a
  // listed pair takes its state from the line (`readCandidate`).
  const unconfirmedRhymes = readUnconfirmedRhymes(judge, declined, ruled, ctx);
  const listed = new Map(unconfirmedRhymes.map((u) => [rulingKey(u.line.word, u.line.rhymeKey), u]));

  const groups = new Map<RhymeKey, CandidateGroup>();
  let newest: string | null = null;

  for (const candidate of candidates) {
    const rhymeKey = candidate.seedRhymeKey;
    const read = readCandidate(candidate, declined, ruled, listed, ctx);

    let group = groups.get(rhymeKey);
    if (group === undefined) {
      group = {
        rhymeKey,
        day: dayFor.get(rhymeKey) ?? null,
        seedWords: [],
        candidates: [],
        outstanding: 0,
      };
      groups.set(rhymeKey, group);
    }
    if (!group.seedWords.includes(candidate.seedWord)) group.seedWords.push(candidate.seedWord);
    group.candidates.push(read);
    if (isOutstanding(read)) group.outstanding += 1;

    // ISO 8601 instants sort lexicographically, which is why the queue's key
    // format writes them the way it does (`candidateKey`).
    if (newest === null || candidate.timestamp > newest) newest = candidate.timestamp;
  }

  const ordered = [...groups.values()].sort(byUrgency);
  for (const group of ordered) {
    group.candidates.sort((a, b) => a.candidate.timestamp.localeCompare(b.candidate.timestamp) || a.word.localeCompare(b.word));
  }

  return {
    groups: ordered,
    total: candidates.length,
    outstanding: ordered.reduce((n, group) => n + group.outstanding, 0),
    newest,
    deferred: readDeferredSection(deferred, ctx),
    unconfirmedRhymes,
  };
}

/**
 * The lines that stand, by the build's rule (`applyUnconfirmedRhymes`), less any
 * for a Declined pair: the screen should not offer a ruling already made.
 */
function readUnconfirmedRhymes(
  judge: JudgeLeftovers,
  declined: ReadonlySet<string>,
  ruled: ReadonlyMap<string, JudgeRulingRecord>,
  ctx: CandidateQueueContext,
): ReadUnconfirmedRhyme[] {
  const { kept } = applyUnconfirmedRhymes(judge.unconfirmed, {
    rhymesByItself: (word, rhymeKey) => gatherEvidence(word, rhymeKey, ctx).rhymesDirectly,
    demotedWords: judge.demotedWords,
  });
  return kept
    .filter((line) => !declined.has(declineKey(line.word, line.rhymeKey)))
    .sort((a, b) => a.rhymeKey.localeCompare(b.rhymeKey) || a.word.localeCompare(b.word))
    .map((line) => {
      const judged = ruled.get(rulingKey(line.word, line.rhymeKey)) ?? null;
      return {
        line,
        judged,
        readings: gatherEvidence(line.word, line.rhymeKey, ctx).direct,
        proposal: judgeProposal(judged?.reading ?? null, line.rhymeKey),
      };
    });
}

/** The Judge's reading as a proposal, its key read after Normalisation as the build reads it. */
function judgeProposal(reading: string | null, target: RhymeKey): JudgeProposal | null {
  const phonemes = phonemesOf(reading);
  if (phonemes === null) return null;
  const pronunciations = new Map([["", [phonemes]]]);
  applyNormalisation({ pronunciations });
  const keys = pronunciations.get("")!.map(rhymeKeyOf);
  const reaches = readingReachesKey(reading, target);
  return { phonemes, key: reaches ? target : (keys.find((k) => k !== null) ?? null), reaches };
}

/**
 * One Candidate's state, in the order the cases rule each other out.
 *
 * - **Resolved first**: a Decline made against an older index is stale once the
 *   word is an Answer. The test is the engine's Answer test, not the rhyme, so a
 *   word without wordhood or a Bonus Word is not resolved. A name is never
 *   resolved by rhyming, which keeps a name the engine accepts today in front of
 *   the editor.
 * - **Then the Decline, before the name check**: a Demotion does not change
 *   `evidence.isName`, so a name below that branch could never be settled.
 * - **Then a name, then a suggested Demotion.**
 * - **Then an Unconfirmed Rhyme**, ahead of the three below so one pair is never
 *   offered two gestures.
 * - **Then the Tier case, then the two that want a reading.** `direct` and
 *   `relatives`/`composed` are exclusive by `gatherEvidence`'s construction.
 */
function readCandidate(
  candidate: SupplementCandidate,
  declined: ReadonlySet<string>,
  ruled: ReadonlyMap<string, JudgeRulingRecord>,
  listed: ReadonlyMap<string, ReadUnconfirmedRhyme>,
  ctx: CandidateQueueContext,
): ReadCandidate {
  const evidence = gatherEvidence(candidate.word, candidate.seedRhymeKey, ctx);
  const judged = ruled.get(rulingKey(evidence.word, candidate.seedRhymeKey)) ?? null;
  const identity: CandidateIdentity = { word: evidence.word, candidate, judged };

  const rhymes = evidence.isWord && !evidence.isName && evidence.rhymesDirectly;
  if (rhymes && ctx.isAnswer(evidence.word)) {
    return { ...identity, state: "resolved", readings: evidence.direct };
  }

  if (declined.has(declineKey(evidence.word, candidate.seedRhymeKey))) {
    return { ...identity, state: "declined" };
  }

  if (evidence.isName) return { ...identity, state: "is-a-name" };

  if (judged?.landed === "suggested-demotion") {
    return { ...identity, state: "suggested-demotion", reason: judged.wordhood?.verdict === "name" ? "proper-noun" : "not-a-known-word" };
  }

  const line = listed.get(rulingKey(evidence.word, candidate.seedRhymeKey));
  if (line !== undefined) return { ...identity, state: "unconfirmed-rhyme", listed: line };

  if (rhymes) return { ...identity, state: "needs-tier", readings: evidence.direct };

  if (evidence.direct.length > 0 && !evidence.rhymesDirectly) {
    return { ...identity, state: "needs-correction", readings: evidence.direct };
  }

  return {
    ...identity,
    state: "addable",
    readings: evidence.direct,
    relatives: evidence.relatives,
    composed: evidence.composed,
  };
}

/**
 * Each key's day, dated by the next time it plays on or after `today`, since
 * every first-lap date eventually passes. A day that will not play again names
 * no day. Should two days share a key the first wins; a duplicate key is a
 * Schedule defect (ADR-0012).
 */
function daysByRhymeKey(schedule: Schedule, today: string): ReadonlyMap<RhymeKey, CandidateDay> {
  const days = new Map<RhymeKey, CandidateDay>();
  for (const day of schedule.days) {
    if (days.has(day.rhymeKey)) continue;
    const date = nextDateOf(schedule, day, today);
    if (date !== null) days.set(day.rhymeKey, toCandidateDay(day, date));
  }
  return days;
}

function toCandidateDay(day: ScheduleDay, date: string): CandidateDay {
  return { date, weekday: day.weekday, week: day.week, seed: day.seed };
}

/**
 * What wants work first, then the soonest day (dated before dateless), then the
 * key, so the order does not depend on the queue's append order.
 */
function byUrgency(a: CandidateGroup, b: CandidateGroup): number {
  const worked = Number(a.outstanding === 0) - Number(b.outstanding === 0);
  if (worked !== 0) return worked;
  const dated = Number(a.day === null) - Number(b.day === null);
  if (dated !== 0) return dated;
  if (a.day !== null && b.day !== null && a.day.date !== b.day.date) {
    return a.day.date.localeCompare(b.day.date);
  }
  return a.rhymeKey.localeCompare(b.rhymeKey);
}
