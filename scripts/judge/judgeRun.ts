import {
  classifyRuling,
  judgeQuestion,
  parseRhymeReply,
  parseTierReply,
  parseWordhoodReply,
  rhymeBatches,
  rhymePrompt,
  TIER_BATCH,
  tierQuestionPrompt,
  WORDHOOD_BATCH,
  wordhoodPrompt,
  type Classification,
  type JudgedPair,
  type JudgeQuestion,
  type RhymeRuling,
  type TierRuling,
  type WordFacts,
  type WordhoodRuling,
} from "../../src/judge.ts";
import { land, parseRulingRecords, type JudgeRulingRecord, type Landings } from "../../src/judgeLanding.ts";
import type { RulesLexicon } from "../../src/judgeRules.ts";
import { applyNormalisation } from "../../src/normalise.ts";
import { rhymeKeyOf, type RhymeKey } from "../../src/phonology.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { callModel, inParallel, type PinnedModel } from "./modelCall.ts";
import type { DataFiles } from "../shared/dataFiles.ts";

/** The model and effort the Judge was measured at. Neither moves without a `judge --score` run at the new setting (ADR-0021). */
export const JUDGE: PinnedModel = { id: "claude-sonnet-5-5", effort: "high" };

/** The Synthetic Player's model is a setting (ADR-0021). */
export const DEFAULT_PLAYER: PinnedModel = { id: "claude-opus-5-6", effort: "high" };

export function judgeReportStem(file: string, model: PinnedModel): string {
  return `judge.${file.replace(/^.*[\\/]/, "").replace(/\.json$/, "")}.${model.id}`;
}

export function wordFacts(index: RhymeIndex, word: string): WordFacts {
  return {
    isWord: index.hasWord(word),
    readings: index.readingsOf(word).map((r) => r.pronunciation),
  };
}

export function rulesLexicon(index: RhymeIndex): RulesLexicon {
  return {
    readingsOf: (w) => index.readingsOf(w).map((r) => r.pronunciation),
    unmergedReadingsOf: (w) => index.unmergedReadingsOf(w),
    isWord: (w) => index.hasWord(w),
    known: (w) => index.tierOf(w).tier === "answer",
  };
}

/**
 * A pinned reading's key after today's Normalisation may not be the one it had when a pair was cut: `utility` was
 * `IH L AH T IY` and is `IH L AH D IY`. Null when that reading is gone and the word's others do not agree on one key.
 */
export function seedKeyNow(index: RhymeIndex, seedWord: string, seedReading: string | null, keyWhenCut?: RhymeKey): RhymeKey | null {
  const keys = index.rhymeKeysOf(seedWord);
  if (seedReading) {
    const pronunciations = new Map([["", [seedReading.split(" ")]]]);
    applyNormalisation({ pronunciations });
    const now = pronunciations.get("")!.map(rhymeKeyOf);
    const hit = keys.find((k) => now.includes(k));
    if (hit) return hit;
  }
  if (keyWhenCut && keys.includes(keyWhenCut)) return keyWhenCut;
  return keys.length === 1 ? keys[0]! : null;
}

export function scheduledKey(seedWord: string, data: DataFiles): RhymeKey | undefined {
  return data.schedule.read().days.find((d) => d.seed === seedWord)?.rhymeKey;
}

export function readRulings(data: DataFiles): JudgeRulingRecord[] {
  const { records, malformed } = parseRulingRecords(data.judgeRulings.text());
  for (const line of malformed) console.error(`judge-rulings.jsonl: dropped a line that does not read: ${line}`);
  return records;
}

/** The record is written last, so a run that stops part way resends what it had not recorded. */
export function landJudgeLeg(leg: JudgeLeg, { data, ...ruled }: { model: string; date: string; data: DataFiles }): Landings {
  const landings = land(leg.items, { ...ruled, scheduledSeeds: new Set(data.schedule.read().days.map((d) => d.seed)) });
  data.supplement.appendJudgeReadings(landings.readings, ruled.date);
  data.unconfirmedRhymes.append(landings.unconfirmedRhymes);
  data.judgeRulings.append(landings.records);
  return landings;
}

export interface LandedWrites {
  readings: { word: string; reading: string }[];
  unconfirmedRhymes: Landings["unconfirmedRhymes"];
  suggestedDemotions: { word: string; rhymeKey: string; reason: string }[];
}

export const noWrites = (): LandedWrites => ({ readings: [], unconfirmedRhymes: [], suggestedDemotions: [] });

export function addWrites(into: LandedWrites, landings: Landings): LandedWrites {
  into.readings.push(...landings.readings.map((r) => ({ word: r.word, reading: r.phonemes.join(" ") })));
  into.unconfirmedRhymes.push(...landings.unconfirmedRhymes);
  into.suggestedDemotions.push(
    ...landings.records
      .filter((r) => r.landed === "suggested-demotion")
      .map((r) => ({ word: r.word, rhymeKey: r.rhymeKey, reason: r.wordhood!.verdict })),
  );
  return into;
}

export interface CandidatePair {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
}

export const candidatePair = ({ word, seedWord, rhymeKey }: CandidatePair): CandidatePair => ({ word, seedWord, rhymeKey });

export const pairLine = (p: CandidatePair): string => `${p.word} for ${p.seedWord} /${p.rhymeKey}/`;

export interface JudgeItem extends CandidatePair {
  question: JudgeQuestion;
}

export interface JudgedItem extends JudgeItem {
  ruling: RhymeRuling;
  wordhood?: WordhoodRuling;
  classification?: Classification;
}

export interface JudgeCalls {
  rhyme: number;
  wordhood: number;
  /** Counted only by a leg that asks the Tier question, so no other run report changes shape. */
  tier?: number;
  fromCache: number;
}

export const noCalls = (): JudgeCalls => ({ rhyme: 0, wordhood: 0, fromCache: 0 });

export function addCalls(into: JudgeCalls, more: JudgeCalls): void {
  into.rhyme += more.rhyme;
  into.wordhood += more.wordhood;
  if (more.tier !== undefined) into.tier = (into.tier ?? 0) + more.tier;
  into.fromCache += more.fromCache;
}

export interface JudgeLeg {
  items: JudgedItem[];
  calls: JudgeCalls;
  answeredBy: string[];
}

interface Tally {
  calls: JudgeCalls;
  answeredBy: Set<string>;
}

interface CallOptions {
  model: PinnedModel;
  run: number;
  label?: string;
}

async function ask(prompt: string, kind: "rhyme" | "wordhood" | "tier", opts: CallOptions, tally: Tally): Promise<string> {
  const reply = await callModel(opts.model, prompt, opts.run, opts.label);
  tally.calls[kind] = (tally.calls[kind] ?? 0) + 1;
  if (reply.cached) tally.calls.fromCache++;
  reply.answeredBy.forEach((m) => tally.answeredBy.add(m));
  return reply.text;
}

async function askRhyme<T extends JudgedPair & { rhymeKey: RhymeKey }>(
  pairs: readonly T[],
  opts: CallOptions,
  tally: Tally,
): Promise<Map<T, RhymeRuling>> {
  const rulings = new Map<T, RhymeRuling>();
  await inParallel(rhymeBatches(pairs).map((batch) => async () => {
    const text = await ask(rhymePrompt(batch), "rhyme", opts, tally);
    parseRhymeReply(text, batch.length).forEach((r, i) => rulings.set(batch[i]!, r));
  }));
  return rulings;
}

async function askOfEachWord<I, R extends { word: string }>(
  items: readonly I[],
  question: { kind: "wordhood" | "tier"; size: number; prompt: (chunk: readonly I[]) => string; parse: (text: string, chunk: readonly I[]) => R[] },
  opts: CallOptions,
  tally: Tally,
): Promise<Map<string, R>> {
  const rulings = new Map<string, R>();
  const chunks = Array.from({ length: Math.ceil(items.length / question.size) }, (_, i) => items.slice(i * question.size, (i + 1) * question.size));
  await inParallel(chunks.map((chunk) => async () => {
    const text = await ask(question.prompt(chunk), question.kind, opts, tally);
    for (const r of question.parse(text, chunk)) rulings.set(r.word, r);
  }));
  return rulings;
}

function askWordhood(words: readonly string[], opts: CallOptions, tally: Tally): Promise<Map<string, WordhoodRuling>> {
  const question = { kind: "wordhood", size: WORDHOOD_BATCH, prompt: wordhoodPrompt, parse: parseWordhoodReply } as const;
  return askOfEachWord([...new Set(words)].sort(), question, opts, tally);
}

export async function askTier(
  pairs: readonly JudgedPair[],
  opts: CallOptions,
): Promise<{ rulings: Map<string, TierRuling>; calls: JudgeCalls; answeredBy: string[] }> {
  const tally: Tally = { calls: { ...noCalls(), tier: 0 }, answeredBy: new Set() };
  const parse = (text: string, chunk: readonly JudgedPair[]) => parseTierReply(text, chunk.map((p) => p.word));
  const rulings = await askOfEachWord(pairs, { kind: "tier", size: TIER_BATCH, prompt: tierQuestionPrompt, parse }, opts, tally);
  if (pairs.length) process.stderr.write("\n");
  return { rulings, calls: tally.calls, answeredBy: [...tally.answeredBy].sort() };
}

export async function askBoth<T extends JudgedPair & { rhymeKey: RhymeKey }>(
  pairs: readonly T[],
  opts: CallOptions,
): Promise<{ rhyme: Map<T, RhymeRuling>; wordhood: Map<string, WordhoodRuling>; calls: JudgeCalls; answeredBy: string[] }> {
  const tally: Tally = { calls: noCalls(), answeredBy: new Set() };
  const rhyme = await askRhyme(pairs, opts, tally);
  const wordhood = await askWordhood(pairs.map((p) => p.word), opts, tally);
  process.stderr.write("\n");
  return { rhyme, wordhood, calls: tally.calls, answeredBy: [...tally.answeredBy].sort() };
}

const NOT_ASKED: RhymeRuling = { verdict: "no-ruling", reading: null, confidence: "low", why: "not sent to the Judge" };

export function rhymeCalls(items: readonly JudgeItem[]): number {
  return rhymeBatches(items.filter((i) => "ask" in i.question)).length;
}

/** `askEvery` is for `--score`: a label set scores the Judge on every pair, whatever the game knows about it now. */
export async function runJudge(
  items: readonly JudgeItem[],
  opts: CallOptions & { askEvery?: boolean; askWordhood: boolean },
): Promise<JudgeLeg> {
  const tally: Tally = { calls: noCalls(), answeredBy: new Set() };
  const rulings = await askRhyme(items.filter((i) => opts.askEvery || "ask" in i.question), opts, tally);

  const judged: JudgedItem[] = items.map((item) => {
    const ruling = rulings.get(item) ?? NOT_ASKED;
    return "ask" in item.question
      ? { ...item, ruling, classification: classifyRuling(item.question.ask, ruling, item.rhymeKey) }
      : { ...item, ruling };
  });

  if (opts.askWordhood) {
    const wordhood = await askWordhood(judged.filter((j) => j.classification?.needsWordhood).map((j) => j.word), opts, tally);
    for (const j of judged) {
      const w = wordhood.get(j.word);
      if (j.classification?.needsWordhood && w && "ask" in j.question) {
        j.wordhood = w;
        j.classification = classifyRuling(j.question.ask, j.ruling, j.rhymeKey, w);
      }
    }
  }
  process.stderr.write("\n");
  return { items: judged, calls: tally.calls, answeredBy: [...tally.answeredBy].sort() };
}

export function reportRuling(j: JudgedItem) {
  return {
    word: j.word,
    seedWord: j.seedWord,
    rhymeKey: j.rhymeKey,
    ...("ask" in j.question ? { knew: j.question.ask } : { setAside: j.question.setAside }),
    verdict: j.ruling.verdict,
    reading: j.ruling.reading,
    confidence: j.ruling.confidence,
    why: j.ruling.why,
    ...(j.classification ? { reachesKey: j.classification.reachesKey, wouldLand: j.classification.lands } : {}),
    ...(j.classification?.needsWordhood ? { wordhood: "not asked" } : {}),
    ...(j.wordhood ? { wordhood: j.wordhood.verdict, wordhoodConfidence: j.wordhood.confidence, wordhoodWhy: j.wordhood.why } : {}),
  };
}

export function landingCounts(items: readonly JudgedItem[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const j of items) if (j.classification) out[j.classification.lands] = (out[j.classification.lands] ?? 0) + 1;
  return out;
}
