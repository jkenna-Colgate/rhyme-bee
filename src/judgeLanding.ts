import { normaliseWord } from "./cmudict.ts";
import { declineKey, declinedPairs, type Decline } from "./declines.ts";
import {
  phonemesOf,
  type Classification,
  type Confidence,
  type RhymeRuling,
  type WhatTheGameKnew,
  type WordhoodRuling,
} from "./judge.ts";
import type { RhymeKey } from "./phonology.ts";
import type { UnconfirmedRhyme } from "./unconfirmedRhymes.ts";

/** A `suggested-demotion` writes only its record: making it is the editor's act. */
export type Landed = "reading" | "unconfirmed-rhyme" | "suggested-demotion" | "nothing";

/** One line of `data/judge-rulings.jsonl`: a Candidate the Judge ruled on, and what landed. */
export interface JudgeRulingRecord {
  /** The day of the run that ruled, in the maintainer's time zone. */
  date: string;
  word: string;
  rhymeKey: RhymeKey;
  seedWord: string;
  model: string;
  knew: WhatTheGameKnew;
  verdict: "rhyme" | "no-rhyme";
  reading: string | null;
  confidence: Confidence;
  why: string;
  wordhood?: { verdict: "word" | "name" | "not-a-word"; confidence: Confidence; why: string };
  landed: Landed;
  heldBack?: "scheduled-seed-word";
}

export interface RuledCandidate {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  ruling: RhymeRuling;
  wordhood?: WordhoodRuling;
  /** Absent for a Candidate the Judge was not asked about. */
  classification?: Classification;
}

export const rulingKey = (word: string, rhymeKey: RhymeKey) => `${normaliseWord(word)} ${rhymeKey}`;

export function ruledPairs(records: readonly JudgeRulingRecord[]): Map<string, JudgeRulingRecord> {
  return new Map(records.map((r) => [rulingKey(r.word, r.rhymeKey), r]));
}

/**
 * A pair already ruled on is never sent again: the Judge is steady but not fixed (one run of five
 * ruled `mow` for `eyebrow` a Rhyme), so one run decides (ADR-0017).
 */
export function planJudging<T extends { word: string; rhymeKey: RhymeKey }>(
  candidates: readonly T[],
  records: readonly JudgeRulingRecord[],
  declines: readonly Decline[] = [],
): { send: T[]; ruledBefore: { candidate: T; record: JudgeRulingRecord }[]; declined: T[] } {
  const ruled = ruledPairs(records);
  const declinedPair = declinedPairs(declines);
  const seen = new Set<string>();
  const send: T[] = [];
  const ruledBefore: { candidate: T; record: JudgeRulingRecord }[] = [];
  const declined: T[] = [];
  for (const candidate of candidates) {
    const key = rulingKey(candidate.word, candidate.rhymeKey);
    const record = ruled.get(key);
    if (record) ruledBefore.push({ candidate, record });
    else if (declinedPair.has(declineKey(candidate.word, candidate.rhymeKey))) declined.push(candidate);
    else if (!seen.has(key)) send.push(candidate);
    seen.add(key);
  }
  return { send, ruledBefore, declined };
}

export interface WrittenReading {
  word: string;
  phonemes: string[];
  seedWord: string;
}

export interface Landings {
  records: JudgeRulingRecord[];
  readings: WrittenReading[];
  unconfirmedRhymes: UnconfirmedRhyme[];
}

export interface LandingContext {
  date: string;
  model: string;
  scheduledSeeds: ReadonlySet<string>;
}

/** A Candidate whose reply could not be read is not recorded, so it is sent again. */
export function land(candidates: readonly RuledCandidate[], ctx: LandingContext): Landings {
  const out: Landings = { records: [], readings: [], unconfirmedRhymes: [] };
  const done = new Set<string>();
  for (const c of candidates) {
    const cl = c.classification;
    if (!cl || c.ruling.verdict === "no-ruling" || c.wordhood?.verdict === "no-ruling") continue;
    if (cl.needsWordhood) throw new Error(`${c.word} for ${c.seedWord} would act, and the wordhood question was not asked`);
    const key = rulingKey(c.word, c.rhymeKey);
    if (done.has(key)) continue;
    done.add(key);

    const word = normaliseWord(c.word);
    let landed: Landed = "nothing";
    let heldBack: JudgeRulingRecord["heldBack"];
    if (cl.lands === "reading") {
      landed = "reading";
      out.readings.push({ word, phonemes: phonemesOf(c.ruling.reading)!, seedWord: c.seedWord });
    } else if (cl.lands === "unconfirmed-rhyme" && ctx.scheduledSeeds.has(word)) {
      heldBack = "scheduled-seed-word";
    } else if (cl.lands === "unconfirmed-rhyme") {
      landed = "unconfirmed-rhyme";
      out.unconfirmedRhymes.push({ word, rhymeKey: c.rhymeKey, writer: `judge:${ctx.model}`, ruling: cl.knew, confidence: cl.confidence });
    } else if (cl.lands === "demotion") {
      landed = "suggested-demotion";
    }

    out.records.push({
      date: ctx.date,
      word,
      rhymeKey: c.rhymeKey,
      seedWord: c.seedWord,
      model: ctx.model,
      knew: cl.knew,
      verdict: c.ruling.verdict,
      reading: c.ruling.reading,
      confidence: c.ruling.confidence,
      why: c.ruling.why,
      ...(c.wordhood ? { wordhood: { verdict: c.wordhood.verdict, confidence: c.wordhood.confidence, why: c.wordhood.why } } : {}),
      landed,
      ...(heldBack ? { heldBack } : {}),
    });
  }
  return out;
}

export function serialiseRulingRecord(record: JudgeRulingRecord): string {
  return `${JSON.stringify(record)}\n`;
}

const LANDED = new Set<string>(["reading", "unconfirmed-rhyme", "suggested-demotion", "nothing"]);

/** A bad line is dropped and reported: an unattended job writes the file, and a dropped line costs only a second ruling. */
export function parseRulingRecords(text: string): { records: JudgeRulingRecord[]; malformed: string[] } {
  const records: JudgeRulingRecord[] = [];
  const malformed: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    let got: unknown;
    try {
      got = JSON.parse(line);
    } catch {
      malformed.push(line);
      continue;
    }
    const r = got as Partial<JudgeRulingRecord> | null;
    if (!r || typeof r.word !== "string" || typeof r.rhymeKey !== "string" || !LANDED.has(r.landed as string)) {
      malformed.push(line);
      continue;
    }
    records.push(r as JudgeRulingRecord);
  }
  return { records, malformed };
}
