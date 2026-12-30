/**
 * Every figure is per labeller: whose ear wins when people disagree is not decided. Only a person's
 * verdicts are stored.
 */

import { classifyRuling, readingReachesKey, type Confidence, type JudgeQuestion, type RhymeRuling, type WordhoodRuling } from "./judge.ts";
import type { RuleDecision } from "./judgeRules.ts";
import type { RhymeKey } from "./phonology.ts";

export type Question = "rhyme" | "wordhood" | "tier";

export const TIER_MARKS = ["easy", "hard-find", "bonus"] as const;

/** `out` is a pair shown and left unruled. */
const VERDICTS: Record<Question, ReadonlySet<string>> = {
  rhyme: new Set(["rhyme", "no-rhyme", "out"]),
  wordhood: new Set(["word", "not-a-word"]),
  tier: new Set(TIER_MARKS),
};

export interface LabelVerdict {
  labeller: string;
  verdict: string;
  on: string;
  /** False for a verdict given after seeing the Judge's ruling. */
  blind: boolean;
  /** A later blind verdict by the same labeller replaced it. */
  superseded?: boolean;
  note?: string;
}

export interface LabelledPair {
  word: string;
  seedWord: string;
  /** The Seed Word's pin when the pair was cut. Its Rhyme Key is worked out again at scoring time. */
  seedReading: string | null;
  rhymeKeyWhenCut: RhymeKey;
  /** Wiktionary's US transcriptions of the word. */
  wiktionary: string[];
  verdicts: LabelVerdict[];
}

export interface LabelSet {
  set: string;
  question: Question;
  labelledBy: string[];
  labelledOn: string;
  blind: boolean;
  /** The tickets whose rules the verdicts follow. */
  rules: string[];
  /** A set the Judge was tuned on: a score on it flatters the Judge. */
  tuning: boolean;
  notes: string[];
  pairs: LabelledPair[];
}

function need<T>(ok: boolean, value: T, what: string): T {
  if (!ok) throw new Error(`label set: ${what}`);
  return value;
}
const str = (o: Record<string, unknown>, k: string, where: string): string => need(typeof o[k] === "string" && o[k] !== "", o[k] as string, `${where} needs a ${k}`);
const strs = (o: Record<string, unknown>, k: string, where: string): string[] =>
  need(Array.isArray(o[k]) && (o[k] as unknown[]).every((x) => typeof x === "string"), o[k] as string[], `${where} needs ${k} as a list of strings`);
const bool = (o: Record<string, unknown>, k: string, where: string): boolean => need(typeof o[k] === "boolean", o[k] as boolean, `${where} needs ${k} as true or false`);
const obj = (x: unknown, where: string): Record<string, unknown> => need(!!x && typeof x === "object" && !Array.isArray(x), x as Record<string, unknown>, `${where} is not an object`);

export function parseLabelSet(json: unknown): LabelSet {
  const o = obj(json, "the file");
  const question = str(o, "question", "the header");
  if (question !== "rhyme" && question !== "wordhood" && question !== "tier") throw new Error(`label set: the question is rhyme, wordhood or tier, not ${question}`);
  const pairs = need(Array.isArray(o.pairs), o.pairs as unknown[], "needs pairs").map((x, i): LabelledPair => {
    const p = obj(x, `pair ${i}`);
    const where = `pair ${i} (${String(p.word)})`;
    const verdicts = need(Array.isArray(p.verdicts), p.verdicts as unknown[], `${where} needs verdicts`).map((y, j): LabelVerdict => {
      const q = obj(y, `${where} verdict ${j}`);
      const at = `${where} verdict ${j}`;
      const verdict = str(q, "verdict", at);
      if (!VERDICTS[question].has(verdict)) throw new Error(`label set: ${at} is ${verdict}, which a ${question} set does not have`);
      return {
        labeller: str(q, "labeller", at),
        verdict,
        on: str(q, "on", at),
        blind: bool(q, "blind", at),
        ...(q.superseded === true ? { superseded: true } : {}),
        ...(typeof q.note === "string" ? { note: q.note } : {}),
      };
    });
    return {
      word: str(p, "word", where),
      seedWord: str(p, "seedWord", where),
      seedReading: typeof p.seedReading === "string" ? p.seedReading : null,
      rhymeKeyWhenCut: str(p, "rhymeKeyWhenCut", where),
      wiktionary: p.wiktionary === undefined ? [] : strs(p, "wiktionary", where),
      verdicts,
    };
  });
  return {
    set: str(o, "set", "the header"),
    question,
    labelledBy: strs(o, "labelledBy", "the header"),
    labelledOn: str(o, "labelledOn", "the header"),
    blind: bool(o, "blind", "the header"),
    rules: strs(o, "rules", "the header"),
    tuning: bool(o, "tuning", "the header"),
    notes: strs(o, "notes", "the header"),
    pairs,
  };
}

export function labellersOf(set: LabelSet): string[] {
  return [...new Set(set.pairs.flatMap((p) => p.verdicts.map((v) => v.labeller)))];
}

export interface ScoringOptions {
  /** The default, and the figure the margin is stated in. */
  blindOnly: boolean;
}

export function standingVerdict(pair: { verdicts: readonly LabelVerdict[] }, labeller: string, opts: ScoringOptions): LabelVerdict | null {
  const standing = pair.verdicts.filter((v) => v.labeller === labeller && !v.superseded && (v.blind || !opts.blindOnly));
  return standing[standing.length - 1] ?? null;
}

export interface RuledPair {
  word: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  question: JudgeQuestion;
  rule: RuleDecision;
  ruling: RhymeRuling;
  verdicts: readonly LabelVerdict[];
}

export interface Tally {
  scored: number;
  agreed: number;
}

export interface Miss {
  word: string;
  seedWord: string;
  label: "rhyme" | "no-rhyme";
  from: "labeller" | "rules";
  ruling: RhymeRuling;
  reachesKey: boolean;
}

export interface RhymeScore extends Tally {
  labeller: string;
  /** Agreement counting any "rhyme" as a Rhyme, whether or not its reading reaches the key. */
  ungated: Tally;
  fromLabeller: Tally;
  fromRules: Tally;
  byCase: Record<string, Tally>;
  byConfidence: Partial<Record<Confidence, Tally>>;
  /** Keyed `label -> ruling`. */
  confusion: Record<string, number>;
  misses: Miss[];
  wouldLand: Partial<Record<"reading" | "unconfirmed-rhyme", { written: number; wrong: number }>>;
}

const bump = (t: Record<string, Tally>, k: string, agreed: boolean) => {
  const x = (t[k] ??= { scored: 0, agreed: 0 });
  x.scored++;
  if (agreed) x.agreed++;
};

export function scoreRhymes(pairs: readonly RuledPair[], labeller: string, opts: ScoringOptions): RhymeScore {
  const score: RhymeScore = {
    labeller, scored: 0, agreed: 0, ungated: { scored: 0, agreed: 0 }, fromLabeller: { scored: 0, agreed: 0 },
    fromRules: { scored: 0, agreed: 0 }, byCase: {}, byConfidence: {}, confusion: {}, misses: [], wouldLand: {},
  };
  for (const p of pairs) {
    const mine = standingVerdict(p, labeller, opts);
    const label = mine ? mine.verdict : p.rule.verdict;
    if (label !== "rhyme" && label !== "no-rhyme") continue;
    const from = mine ? "labeller" : "rules";
    const reachesKey = p.ruling.verdict === "rhyme" && readingReachesKey(p.ruling.reading, p.rhymeKey);
    const judged = reachesKey ? "rhyme" : "no-rhyme";
    const agreed = judged === label;

    score.scored++;
    if (agreed) score.agreed++;
    score.ungated.scored++;
    if ((p.ruling.verdict === "rhyme" ? "rhyme" : "no-rhyme") === label) score.ungated.agreed++;
    const source = from === "labeller" ? score.fromLabeller : score.fromRules;
    source.scored++;
    if (agreed) source.agreed++;
    bump(score.byCase, "ask" in p.question ? p.question.ask : p.question.setAside, agreed);
    bump(score.byConfidence as Record<string, Tally>, p.ruling.confidence, agreed);
    score.confusion[`${label} -> ${judged}`] = (score.confusion[`${label} -> ${judged}`] ?? 0) + 1;
    if (!agreed) score.misses.push({ word: p.word, seedWord: p.seedWord, label, from, ruling: p.ruling, reachesKey });

    if ("ask" in p.question) {
      const lands = classifyRuling(p.question.ask, p.ruling, p.rhymeKey).lands;
      if (lands === "reading" || lands === "unconfirmed-rhyme") {
        const w = (score.wouldLand[lands] ??= { written: 0, wrong: 0 });
        w.written++;
        if (label === "no-rhyme") w.wrong++;
      }
    }
  }
  return score;
}

export interface WordhoodScore {
  labeller: string;
  caught: Tally;
  leftAlone: Tally;
  misses: { word: string; label: string; ruling: WordhoodRuling }[];
}

export function scoreWordhood(
  pairs: readonly { word: string; verdicts: readonly LabelVerdict[] }[],
  rulings: readonly WordhoodRuling[],
  labeller: string,
  opts: ScoringOptions,
): WordhoodScore {
  const byWord = new Map(rulings.map((r) => [r.word, r]));
  const score: WordhoodScore = { labeller, caught: { scored: 0, agreed: 0 }, leftAlone: { scored: 0, agreed: 0 }, misses: [] };
  for (const p of pairs) {
    const label = standingVerdict(p, labeller, opts)?.verdict;
    const ruling = byWord.get(p.word);
    if (!label || !ruling) continue;
    const held = ruling.verdict !== "word";
    const t = label === "not-a-word" ? score.caught : score.leftAlone;
    const agreed = held === (label === "not-a-word");
    t.scored++;
    if (agreed) t.agreed++;
    else score.misses.push({ word: p.word, label, ruling });
  }
  return score;
}
