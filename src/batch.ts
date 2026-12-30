import { normaliseWord } from "./cmudict.ts";
import { declineKey, declinedPairs, type Decline } from "./declines.ts";
import {
  phonemesOf,
  readingReachesKey,
  RHYME_BATCH,
  TIER_BATCH,
  WORDHOOD_BATCH,
  type Confidence,
  type RhymeVerdict,
  type WhatTheGameKnew,
} from "./judge.ts";
import { rulingKey, type JudgeRulingRecord, type Landed } from "./judgeLanding.ts";
import type { Pronunciation, RhymeKey } from "./phonology.ts";
import type { RhymeIndex } from "./rhymeIndex.ts";
import { addDays, isCalendarDate, scheduledDayFor, type Schedule } from "./schedule.ts";
import type { TierVerdict } from "./tierOverride.ts";
import type { Verdict } from "./verdict.ts";

export interface BatchSeed {
  /** Null for a Seed Word named rather than scheduled. */
  date: string | null;
  seedWord: string;
  rhymeKey: RhymeKey;
  played: boolean;
}

/** Unplayed days come first, since a day still to come ships unchecked. */
export function batchBlock(schedule: Schedule, from: string, to: string, today: string): BatchSeed[] {
  for (const d of [from, to]) if (!isCalendarDate(d)) throw new Error(`"${d}" is not a calendar date`);
  if (to < from) throw new Error(`the range runs backwards: ${from} to ${to}`);
  const seen = new Set<string>();
  const block: BatchSeed[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = scheduledDayFor(schedule, date);
    if (!day) throw new Error(`the Schedule has no day for ${date}`);
    if (seen.has(day.seed)) continue;
    seen.add(day.seed);
    block.push({ date, seedWord: day.seed, rhymeKey: day.rhymeKey, played: day.date < today });
  }
  return [...block.filter((s) => !s.played), ...block.filter((s) => s.played)];
}

/** Each entry is `word` or `word=RHYME KEY`; with no key stated, the one whose family holds most Answers. */
export function namedBlock(asked: readonly string[], index: RhymeIndex): BatchSeed[] {
  const block: BatchSeed[] = [];
  for (const entry of asked) {
    const at = entry.indexOf("=");
    const seedWord = normaliseWord(at < 0 ? entry : entry.slice(0, at));
    const stated = at < 0 ? undefined : entry.slice(at + 1).trim();
    if (block.some((s) => s.seedWord === seedWord)) continue;
    const answersOn = (key: RhymeKey) => index.familyOf(key).members.filter((m) => m.tier === "answer").length;
    const rhymeKey = stated ?? [...index.rhymeKeysOf(seedWord)].sort((a, b) => answersOn(b) - answersOn(a))[0];
    if (rhymeKey === undefined) throw new Error(`${seedWord} has no reading, so it has no Rhyme Key to play a Batch on`);
    index.pinSeed(seedWord, rhymeKey); // throws, naming the word, when it does not pin there
    block.push({ date: null, seedWord, rhymeKey, played: false });
  }
  return block;
}

/**
 * The most words on another key, per word on the Seed Word's own, before a run counts as misheard.
 * Over 275 runs, misheard ones ran at 8 or more, healthy ones at 1.3 or less, and partial drifts
 * reached 3.1 (#252).
 */
export const DEFAULT_OFF_KEY_RATIO = 5;

export interface KeyCount {
  withReading: number;
  onKey: number;
  topOther: { rhymeKey: RhymeKey; words: number } | null;
  offKey: boolean;
}

/** A word with the Seed Word's key counts as on key only, since it rhymes whatever else it is (`read` for `bed`). */
export function keyCount(
  words: readonly string[],
  seedKey: RhymeKey,
  keysOf: (word: string) => readonly RhymeKey[],
  ratio: number = DEFAULT_OFF_KEY_RATIO,
): KeyCount {
  let withReading = 0;
  let onKey = 0;
  const others = new Map<RhymeKey, number>();
  for (const word of new Set(words)) {
    const keys = keysOf(word);
    if (keys.length === 0) continue;
    withReading++;
    if (keys.includes(seedKey)) onKey++;
    else for (const k of new Set(keys)) others.set(k, (others.get(k) ?? 0) + 1);
  }
  const top = [...others].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const topOther = top ? { rhymeKey: top[0], words: top[1] } : null;
  return { withReading, onKey, topOther, offKey: topOther !== null && topOther.words > ratio * onKey };
}

export type LookAttempt = "keep" | "re-run" | "untested";

export function lookAttempt(offKey: readonly boolean[]): LookAttempt {
  if (offKey.length === 0) throw new Error("a look has no run to decide on yet");
  if (!offKey[offKey.length - 1]) return "keep";
  return offKey.length === 1 ? "re-run" : "untested";
}

/** A Bonus Word's knownness is null when the prevalence data has none. */
export type CandidateGame =
  | { outcome: "bonus"; knownness: number | null; byVerdict: boolean }
  | { outcome: Exclude<Verdict["outcome"], "bonus"> };

export function candidateGame(verdict: Verdict, tierVerdict?: TierVerdict): CandidateGame {
  return verdict.outcome === "bonus"
    ? { outcome: "bonus", knownness: verdict.knownness, byVerdict: tierVerdict === "bonus" }
    : { outcome: verdict.outcome };
}

export interface LookCandidate {
  word: string;
  /** Absent for a Candidate the Judge was not asked about. */
  ruling?: { verdict: RhymeVerdict; reachesKey: boolean; landed?: Landed };
  /** What the game does with the word after the look's corrections; absent when not read. */
  game?: CandidateGame;
}

export interface LookTrust {
  failures: string[];
  excused: string[];
}

/**
 * A Bonus Word with no knownness and no editor's verdict still counts as a failure, since that is
 * how a common word (`fool` for `cool`) becomes one by accident (ADR-0021).
 */
export function trustFailures(candidates: readonly LookCandidate[], answerLine: number): LookTrust {
  const trust: LookTrust = { failures: [], excused: [] };
  for (const { word, ruling: r, game } of candidates) {
    if (!(r?.verdict === "rhyme" && r.reachesKey && r.landed !== "unconfirmed-rhyme" && r.landed !== "suggested-demotion")) continue;
    const judged = game?.outcome === "bonus" &&
      (game.byVerdict || (game.knownness !== null && game.knownness < answerLine));
    (judged ? trust.excused : trust.failures).push(word);
  }
  return trust;
}

/** A Rhyme ruling that landed nothing, put to the maintainer in the sitting (ADR-0021). */
export interface UndecidedRhyme {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  knew: WhatTheGameKnew;
  confidence: Confidence;
  why: string;
  heard: string | null;
  /** `heard` as ARPABET; null when it does not parse or misses the key, so one must be typed. */
  reading: Pronunciation | null;
}

export function undecidedRhymes(rulings: readonly JudgeRulingRecord[], declines: readonly Decline[] = []): UndecidedRhyme[] {
  const declined = declinedPairs(declines);
  const seen = new Set<string>();
  const out: UndecidedRhyme[] = [];
  for (const r of rulings) {
    const key = rulingKey(r.word, r.rhymeKey);
    if (r.verdict !== "rhyme" || r.landed !== "nothing" || seen.has(key) || declined.has(declineKey(r.word, r.rhymeKey))) continue;
    seen.add(key);
    out.push({
      word: r.word, seedWord: r.seedWord, rhymeKey: r.rhymeKey, knew: r.knew, confidence: r.confidence, why: r.why,
      heard: r.reading,
      reading: readingReachesKey(r.reading, r.rhymeKey) ? phonemesOf(r.reading) : null,
    });
  }
  return out;
}

/** A word with no knownness is a Bonus Word whatever it is, so the maintainer Tiers it. */
export interface UntieredWord {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
}

/** Only this Batch's rulings: a word written in by an earlier Batch was listed then. */
export function untieredWrittenIn(
  rulings: readonly JudgeRulingRecord[],
  knownness: (word: string) => number | null,
): UntieredWord[] {
  const seen = new Set<string>();
  const out: UntieredWord[] = [];
  for (const r of rulings) {
    if (r.landed !== "reading" || seen.has(r.word)) continue;
    seen.add(r.word);
    if (knownness(r.word) === null) out.push({ word: r.word, seedWord: r.seedWord, rhymeKey: r.rhymeKey });
  }
  return out;
}

/** The word scores with nobody having looked, and knownness measures recognition, not Retrieval (ADR-0015). */
export interface WrittenInAnswer {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  knownness: number;
}

export function writtenInAnswers(
  rulings: readonly JudgeRulingRecord[],
  knownness: (word: string) => number | null,
  answerLine: number,
): WrittenInAnswer[] {
  const seen = new Set<string>();
  const bySeed = new Map<string, WrittenInAnswer[]>();
  for (const r of rulings) {
    if (r.landed !== "reading" || seen.has(r.word)) continue;
    seen.add(r.word);
    const k = knownness(r.word);
    if (k === null || k < answerLine) continue;
    const group = bySeed.get(r.seedWord) ?? [];
    group.push({ word: r.word, seedWord: r.seedWord, rhymeKey: r.rhymeKey, knownness: k });
    bySeed.set(r.seedWord, group);
  }
  return [...bySeed.values()].flat();
}

export interface TrustGate {
  /** The most Trust failures a passing look may find. */
  k: number;
  /** The most looks a day is given, the first included. */
  n: number;
}

/** Starting values, to be tuned over Batches: neither is claimed to be right. */
export const DEFAULT_TRUST_GATE: TrustGate = { k: 1, n: 3 };

export type TrustResult = "pass" | "fail" | "untested";

export function trustVerdict(failuresPerLook: readonly number[], gate: TrustGate): "pass" | "fail" | "look-again" {
  if (gate.n < 2) throw new Error(`n is ${gate.n}: the gate needs a look after the first, which comes before any fix`);
  if (failuresPerLook.length === 0) throw new Error("no look has been played");
  if (failuresPerLook.length > gate.n) throw new Error(`${failuresPerLook.length} looks played, over n = ${gate.n}`);
  if (failuresPerLook.length === 1) return "look-again";
  if (failuresPerLook[failuresPerLook.length - 1]! <= gate.k) return "pass";
  return failuresPerLook.length === gate.n ? "fail" : "look-again";
}

export interface BatchCallPlan {
  seeds: number;
  gate: TrustGate;
  /** The most rhyme calls the Judge may make on one look before the Batch stops. */
  maxJudgeCalls?: number;
  hunt: { rhyme: number; wordhood: number };
}

export interface ModelCost {
  model: string;
  fewest: number;
  most: number;
  /** An Opus run needs its cost stated and the maintainer's yes. */
  opus: boolean;
}

export const isOpus = (model: string): boolean => /opus/.test(model);

/** Rhyme calls a look may take, scaled by the Batch: a fixed cap stops a large Batch before it judges anything. */
export const JUDGE_CALLS_PER_SEED = 2;

export function judgeCallCap(plan: Pick<BatchCallPlan, "seeds" | "maxJudgeCalls">): number {
  return plan.maxJudgeCalls ?? JUDGE_CALLS_PER_SEED * plan.seeds;
}

/** At fewest two looks, since the first comes before any fix; at most `n` looks of two runs, the second after an off-key one. */
export function batchCost(plan: BatchCallPlan, models: { player: string; judge: string }): ModelCost[] {
  const hunt = plan.hunt.rhyme + plan.hunt.wordhood;
  const cap = judgeCallCap(plan);
  const perLook = cap + Math.ceil((cap * RHYME_BATCH) / WORDHOOD_BATCH);
  const tier = Math.ceil((plan.gate.n * cap * RHYME_BATCH) / TIER_BATCH);
  const legs = [
    { model: models.player, fewest: plan.seeds * 2, most: plan.seeds * plan.gate.n * 2 },
    { model: models.judge, fewest: hunt, most: hunt + plan.gate.n * perLook + tier },
  ];
  const costs: ModelCost[] = [];
  for (const leg of legs) {
    const same = costs.find((c) => c.model === leg.model);
    if (same) {
      same.fewest += leg.fewest;
      same.most += leg.most;
    } else {
      costs.push({ ...leg, opus: isOpus(leg.model) });
    }
  }
  return costs;
}

export interface BatchEntry {
  /** The day the Batch was run. */
  date: string;
  rhymeKey: RhymeKey;
  trust: TrustResult;
  /** The first look first. Empty for a day untested on its first look. */
  failuresPerLook: number[];
  gate: TrustGate;
  playerModel: string;
  /** Absent, like `judgeEffort`, from a Batch run before the scripts set an effort. */
  playerEffort?: string;
  judgeModel: string;
  judgeEffort?: string;
  /** The run report's path, from the repository root. */
  report: string;
  /** Absent when the hunt did not run. */
  noFalseAccepts?: NoFalseAcceptsEntry;
}

export interface NoFalseAcceptsEntry {
  result: "pass" | "fail";
  hunted: number;
  listed: number;
  unruled: string[];
  stillScored: string[];
}

const strings = (v: unknown): boolean => Array.isArray(v) && v.every((s) => typeof s === "string");

function isNoFalseAccepts(e: unknown): e is NoFalseAcceptsEntry {
  const x = e as Partial<NoFalseAcceptsEntry> | null;
  return !!x && (x.result === "pass" || x.result === "fail") && typeof x.hunted === "number" && typeof x.listed === "number" && strings(x.unruled) && strings(x.stillScored);
}

export interface BatchRecord {
  seeds: Record<string, BatchEntry[]>;
}

const NOTE =
  "Which Seed Words have been through a Batch, and with what result (#267). Written by the batch command; " +
  "a Seed Word with no entry has not been checked. Each Batch's run report is in data/judge-runs/.";

const RESULTS: readonly string[] = ["pass", "fail", "untested"];

function isEntry(e: unknown): e is BatchEntry {
  const x = e as Partial<BatchEntry> | null;
  return (
    !!x &&
    typeof x.date === "string" &&
    typeof x.rhymeKey === "string" &&
    RESULTS.includes(x.trust as string) &&
    Array.isArray(x.failuresPerLook) && x.failuresPerLook.every((f) => typeof f === "number") &&
    typeof x.gate?.k === "number" && typeof x.gate.n === "number" &&
    typeof x.playerModel === "string" &&
    (x.playerEffort === undefined || typeof x.playerEffort === "string") &&
    typeof x.judgeModel === "string" &&
    (x.judgeEffort === undefined || typeof x.judgeEffort === "string") &&
    typeof x.report === "string" &&
    (x.noFalseAccepts === undefined || isNoFalseAccepts(x.noFalseAccepts))
  );
}

/** A changed shape is refused, lest a checked Seed Word read as unchecked. */
export function parseBatchRecord(text: string | null): BatchRecord {
  if (text === null) return { seeds: {} };
  const raw = JSON.parse(text) as { seeds?: unknown };
  if (typeof raw?.seeds !== "object" || raw.seeds === null) throw new Error("data/batches.json has no seeds");
  for (const [seed, entries] of Object.entries(raw.seeds)) {
    if (!Array.isArray(entries) || !entries.every(isEntry)) throw new Error(`data/batches.json: the entries for ${seed} do not read`);
  }
  return { seeds: raw.seeds as Record<string, BatchEntry[]> };
}

export function batchesOf(record: BatchRecord, seedWord: string): BatchEntry[] {
  return record.seeds[seedWord] ?? [];
}

export function recordBatches(record: BatchRecord, results: readonly { seedWord: string; entry: BatchEntry }[]): BatchRecord {
  const seeds: Record<string, BatchEntry[]> = {};
  for (const [seed, entries] of Object.entries(record.seeds)) seeds[seed] = [...entries];
  for (const { seedWord, entry } of results) seeds[seedWord] = [...(seeds[seedWord] ?? []).filter((e) => e.report !== entry.report), entry];
  return { seeds };
}

export function serialiseBatchRecord(record: BatchRecord): string {
  const seeds = Object.keys(record.seeds).sort().map((s) =>
    `    ${JSON.stringify(s)}: [\n${record.seeds[s]!.map((e) => `      ${JSON.stringify(e)}`).join(",\n")}\n    ]`);
  return `{\n  "note": ${JSON.stringify(NOTE)},\n  "seeds": {${seeds.length ? `\n${seeds.join(",\n")}\n  ` : ""}}\n}\n`;
}
