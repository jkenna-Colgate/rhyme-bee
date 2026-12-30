/** A Candidate's state is derived on every read and never stored, so a fix landing anywhere in the build clears it. */

import { declineKey, declinedPairs, type Decline } from "../../src/declines.ts";
import type { DemotionReason } from "../../src/demotions.ts";
import { phonemesOf, readingReachesKey } from "../../src/judge.ts";
import { ruledPairs, rulingKey, type JudgeRulingRecord } from "../../src/judgeLanding.ts";
import { applyNormalisation } from "../../src/normalise.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "../../src/phonology.ts";
import { applyUnconfirmedRhymes, type UnconfirmedRhyme } from "../../src/unconfirmedRhymes.ts";
import { nextDateOf, type Schedule, type ScheduleDay, type Weekday } from "../../src/schedule.ts";
import type { SupplementCandidate } from "../../src/supplementCandidate.ts";
import {
  gatherEvidence,
  type ComposedReading,
  type EvidenceContext,
  type ReadingEvidence,
  type RelativeEvidence,
} from "../../src/supplementEvidence.ts";
import {
  readDeferredSection,
  type DeferredRecord,
  type DeferredSection,
} from "./editorDeferred.ts";

export interface CandidateQueueContext extends EvidenceContext {
  /** Has every standing Tier verdict applied, so one written in the pass resolves a Candidate before the next build. */
  isAnswer: (word: string) => boolean;
  today: string;
}

export interface CandidateIdentity {
  word: string;
  candidate: SupplementCandidate;
  judged: JudgeRulingRecord | null;
}

export type ReadCandidate =
  | (CandidateIdentity & { state: "resolved"; readings: ReadingEvidence[] })
  | (CandidateIdentity & { state: "declined" })
  | (CandidateIdentity & { state: "needs-tier"; readings: ReadingEvidence[] })
  | (CandidateIdentity & { state: "is-a-name" })
  | (CandidateIdentity & {
      state: "suggested-demotion";
      reason: DemotionReason;
    })
  | (CandidateIdentity & {
      state: "unconfirmed-rhyme";
      listed: ReadUnconfirmedRhyme;
    })
  | (CandidateIdentity & { state: "needs-correction"; readings: ReadingEvidence[] })
  | (CandidateIdentity & {
      state: "addable";
      /** Non-empty only where the word reads on the target but lacks wordhood, which only the supplement can grant (ADR-0009). */
      readings: ReadingEvidence[];
      relatives: RelativeEvidence[];
      composed: ComposedReading | null;
    });

export type CandidateState = ReadCandidate["state"];

/** Counted rather than filtered out, so a fully judged group reads as done instead of vanishing. */
const SETTLED: ReadonlySet<CandidateState> = new Set<CandidateState>(["resolved", "declined"]);

export function isOutstanding(candidate: ReadCandidate): boolean {
  return !SETTLED.has(candidate.state);
}

/** No answer count or Difficulty: those are the day readout's to report, and a second copy could disagree. */
export interface CandidateDay {
  date: string;
  weekday: Weekday;
  week: number;
  seed: string;
}

export interface CandidateGroup {
  rhymeKey: RhymeKey;
  /** `null` is common: an Appeal raised in Free Play carries a Seed Word the schedule never had. */
  day: CandidateDay | null;
  /** More than one is two Puzzles' players Appealing into one family. */
  seedWords: string[];
  candidates: ReadCandidate[];
  outstanding: number;
}

export interface CandidateQueueReadout {
  groups: CandidateGroup[];
  total: number;
  outstanding: number;
  /** The R2 pull is a CLI step, so a list that is stale because nobody pulled must look stale rather than empty. */
  newest: string | null;
  deferred: DeferredSection;
  /** Here, not on the day readout, which the day view narrows to its key. */
  unconfirmedRhymes: ReadUnconfirmedRhyme[];
}

export interface JudgeLeftovers {
  rulings: readonly JudgeRulingRecord[];
  unconfirmed: string;
  demotedWords: ReadonlySet<string>;
}

const NOTHING_FROM_THE_JUDGE: JudgeLeftovers = { rulings: [], unconfirmed: "", demotedWords: new Set() };

export interface JudgeProposal {
  /** As the Judge wrote it, which is what a Confirm writes to the supplement. */
  phonemes: Pronunciation;
  /** After Normalisation: the line's own when it reaches it. */
  key: RhymeKey | null;
  reaches: boolean;
}

export interface ReadUnconfirmedRhyme {
  line: UnconfirmedRhyme;
  judged: JudgeRulingRecord | null;
  readings: ReadingEvidence[];
  proposal: JudgeProposal | null;
}

/**
 * Takes the evidence context rather than the index: under the Normalisation the build applies, a Rhyme Key
 * computed here and one from the artifact agree. The deferred section is derived against the same `ctx`, so a word
 * cannot be answered in one section and outstanding in the other.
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
 * The order matters. A Decline made against an older index is stale once the word is an Answer, so resolved comes
 * first, though a name is never resolved by rhyming. The Decline comes before the name check, because a Demotion
 * leaves `isName` as it is and a name could never be settled below it. An Unconfirmed Rhyme comes before the states
 * that want a Tier or a reading, so one pair is never offered two gestures.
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
 * Dated by the next time the day plays, since every first-lap date eventually passes. Two days on one key is a
 * Schedule defect (ADR-0012), and the first wins.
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
