/**
 * The Tier sitting (ADR-0003, amended 2026-11-10). E, H and B below are the marks `easy`, `hard-find`
 * and `bonus`.
 */

import { DEFAULT_PLAYABLE_BAND, measureAnswers } from "./curation.ts";
import { testEcho, type EchoLexicon, type EchoPuzzle } from "./echo.ts";
import { standingVerdict, TIER_MARKS, type LabelSet } from "./judgeLabels.ts";
import { weekdayOf, type PuzzleFacts } from "./schedule.ts";
import { DEFAULT_SCORING_CONFIG, type ScoringConfig } from "./scoring.ts";
import { verdictForValue } from "./tierOverride.ts";
import { tierFor, type Tier } from "./verdict.ts";

export interface SittingAnswer {
  word: string;
  length: number;
  /** As built, so a word with a Tier verdict or a move holds its sentinel. */
  knownness: number | null;
}

export interface SittingDay {
  date: string;
  week: number;
  seedWord: string;
  rhymeKey: string;
  seedKnownness: number | null;
  answers: SittingAnswer[];
}

export interface SittingItem {
  word: string;
  seedWord: string;
  rhymeKey: string;
}

export interface BandOptions {
  from: number;
  /** Exclusive. */
  to: number;
  width: number;
}

export const SITTING_BANDS: BandOptions = { from: 0, to: 2.5, width: 0.25 };

export interface DrawOptions {
  bands: BandOptions;
  perBand: number;
  /** Fixed, so the same build draws the same sample. */
  seed: number;
}

export const DEFAULT_DRAW: DrawOptions = { bands: SITTING_BANDS, perBand: 15, seed: 309 };

/** mulberry32: the draw must repeat exactly, so `Math.random` will not do. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export function bandCount(bands: BandOptions): number {
  return Math.round((bands.to - bands.from) / bands.width);
}

export function bandOf(knownness: number, bands: BandOptions): number | null {
  if (knownness < bands.from || knownness >= bands.to) return null;
  return Math.min(bandCount(bands) - 1, Math.floor((knownness - bands.from) / bands.width + 1e-9));
}

export function bandEdge(band: number, bands: BandOptions): number {
  return Number((bands.from + band * bands.width).toFixed(6));
}

/** False for a value compiled from a verdict. */
export function measured(knownness: number | null): knownness is number {
  return knownness !== null && verdictForValue(knownness) === null;
}

/**
 * Shuffled across bands so the order says nothing about knownness. Words carrying a verdict are left
 * out: their value says what the editor decided, not how well the word is known.
 */
export function drawSample(days: readonly SittingDay[], opts: DrawOptions = DEFAULT_DRAW): SittingItem[] {
  const random = seeded(opts.seed);
  const byWord = new Map<string, { band: number; days: SittingDay[] }>();
  for (const d of days) {
    for (const a of d.answers) {
      if (!measured(a.knownness)) continue;
      const band = bandOf(a.knownness, opts.bands);
      if (band === null) continue;
      const seen = byWord.get(a.word);
      if (seen) seen.days.push(d);
      else byWord.set(a.word, { band, days: [d] });
    }
  }
  const words = [...byWord.keys()].sort();
  const chosen: SittingItem[] = [];
  for (let band = 0; band < bandCount(opts.bands); band++) {
    const inBand = words.filter((w) => byWord.get(w)!.band === band);
    for (const word of shuffle(inBand, random).slice(0, opts.perBand)) {
      const on = byWord.get(word)!.days;
      const d = on[Math.floor(random() * on.length)]!;
      chosen.push({ word, seedWord: d.seedWord, rhymeKey: d.rhymeKey });
    }
  }
  return shuffle(chosen, random);
}

export type Mark = (typeof TIER_MARKS)[number];

export interface MarkedWord {
  word: string;
  knownness: number;
  /** Word frequency (Zipf, US) from the prevalence data, read through the same stem; null without a row. */
  frequency: number | null;
  mark: Mark;
}

export interface BandTally {
  band: number;
  from: number;
  easy: number;
  hardFind: number;
  bonus: number;
}

export interface PlacedLines {
  bands: BandTally[];
  /** Null when the highest marked band is itself half or more B, so no band can carry the line. */
  answerLine: number | null;
  /**
   * Null when no band from the Answer line up has an E majority: the H marks are too noisy to place
   * it, and `rareShareLine` stands in.
   */
  rareLine: number | null;
  /** The rare line that keeps today's share of Answers rare above the placed Answer line. */
  rareShareLine: number;
  rareShare: number;
  /**
   * The placed lines, with `rareShareLine` where no rare line could be placed and the top of the
   * sitting where no Answer line could be.
   */
  inForce: Lines;
}

export interface Lines {
  answerLine: number;
  rareLine: number;
}

export interface PlacementContext {
  days: readonly SittingDay[];
  today: Lines;
}

function measuredAnswers(days: readonly SittingDay[]): number[] {
  return days.flatMap((d) => d.answers.map((a) => a.knownness).filter(measured));
}

export function rareShareLine(days: readonly SittingDay[], today: Lines, answerLine: number): { share: number; line: number } {
  const all = measuredAnswers(days);
  const answersToday = all.filter((k) => k >= today.answerLine);
  const share = answersToday.length === 0 ? 0 : answersToday.filter((k) => k < today.rareLine).length / answersToday.length;
  const pool = all.filter((k) => k >= answerLine).sort((a, b) => a - b);
  const q = Math.floor(share * pool.length);
  if (q === 0) return { share, line: answerLine };
  if (q >= pool.length) return { share, line: pool[pool.length - 1]! + 1e-6 };
  return { share, line: (pool[q - 1]! + pool[q]!) / 2 };
}

function tallyBands(marks: readonly MarkedWord[], bands: BandOptions): BandTally[] {
  const tallies: BandTally[] = [];
  for (let band = 0; band < bandCount(bands); band++) tallies.push({ band, from: bandEdge(band, bands), easy: 0, hardFind: 0, bonus: 0 });
  for (const m of marks) {
    const band = bandOf(m.knownness, bands);
    if (band === null) continue;
    const t = tallies[band]!;
    if (m.mark === "easy") t.easy++;
    else if (m.mark === "hard-find") t.hardFind++;
    else t.bonus++;
  }
  return tallies;
}

const total = (t: BandTally) => t.easy + t.hardFind + t.bonus;

export function marksOf(set: LabelSet, labeller: string): { word: string; seedWord: string; mark: Mark }[] {
  if (set.question !== "tier") throw new Error(`${set.set} asks the ${set.question} question, not the tier question`);
  return set.pairs.flatMap((p) => {
    const v = standingVerdict(p, labeller, { blindOnly: true });
    return v ? [{ word: p.word, seedWord: p.seedWord, mark: v.verdict as Mark }] : [];
  });
}

export function placeLines(
  context: PlacementContext,
  marks: readonly MarkedWord[],
  bands: BandOptions = SITTING_BANDS,
): PlacedLines {
  const tallies = tallyBands(marks, bands);
  const marked = tallies.filter((t) => total(t) > 0);
  // A tie goes to Bonus Word: play can promote it, and nothing demotes an Answer.
  let answerLine: number | null = null;
  for (let i = marked.length - 1; i >= 0; i--) {
    const t = marked[i]!;
    if (t.bonus * 2 >= total(t)) break;
    answerLine = t.from;
  }
  const answerLineInForce = answerLine ?? bands.to;
  const rareLine = marked.find((t) => t.from >= answerLineInForce && t.easy * 2 > total(t))?.from ?? null;
  const share = rareShareLine(context.days, context.today, answerLineInForce);
  return {
    bands: tallies,
    answerLine,
    rareLine,
    rareShareLine: share.line,
    rareShare: share.share,
    inForce: { answerLine: answerLineInForce, rareLine: rareLine ?? share.line },
  };
}

/**
 * `agreement` is scored on the marks the cut was fitted to, so a signal with more cuts scores higher
 * regardless. `heldOut` is leave-one-out, which says how it would do on marks not yet given.
 */
export interface SignalScore {
  agreement: number;
  heldOut: number;
}

export interface SignalCut extends SignalScore {
  cut: number;
}

export interface SignalComparison {
  knownness: SignalCut;
  frequency: SignalCut;
  /** B when below either. */
  combined: SignalScore & { knownnessMinimum: number; frequencyCut: number };
  /** Only the held-out margin counts: the combined signal contains every knownness cut, so in sample it never loses. */
  combinedOverKnownness: SignalScore;
}

/** Subtracting would give NaN for two words with no frequency (-Infinity). */
const ascending = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

/** Midway between neighbours, so a held-out word is called by the nearer fitted value. */
function cutsOf(values: readonly number[]): number[] {
  const distinct = [...new Set(values)].sort(ascending);
  const cuts = [-Infinity];
  for (let i = 1; i < distinct.length; i++) {
    const below = distinct[i - 1]!;
    cuts.push(Number.isFinite(below) ? (below + distinct[i]!) / 2 : distinct[i]!);
  }
  cuts.push(Infinity);
  return cuts;
}

function fitCut(values: readonly number[], isB: readonly boolean[], fit: readonly number[]): { cut: number; agreed: number } {
  let best = { cut: -Infinity, agreed: -1 };
  for (const cut of cutsOf(fit.map((i) => values[i]!))) {
    let agreed = 0;
    for (const i of fit) if (values[i]! < cut === isB[i]) agreed++;
    if (agreed > best.agreed) best = { cut, agreed };
  }
  return best;
}

/** For each minimum, the words at or above it are swept once in frequency order. */
function fitCombined(
  k: readonly number[],
  f: readonly number[],
  isB: readonly boolean[],
  fit: readonly number[],
): { knownnessMinimum: number; frequencyCut: number; agreed: number } {
  const byFrequency = [...fit].sort((a, b) => ascending(f[a]!, f[b]!));
  const frequencyCuts = cutsOf(fit.map((i) => f[i]!));
  let best = { knownnessMinimum: -Infinity, frequencyCut: -Infinity, agreed: -1 };
  for (const knownnessMinimum of cutsOf(fit.map((i) => k[i]!))) {
    let belowAgreed = 0;
    let aboveNotB = 0;
    for (const i of fit) {
      if (k[i]! < knownnessMinimum) belowAgreed += isB[i] ? 1 : 0;
      else aboveNotB += isB[i] ? 0 : 1;
    }
    let next = 0;
    let calledBRight = 0;
    let calledBWrong = 0;
    for (const frequencyCut of frequencyCuts) {
      for (; next < byFrequency.length && f[byFrequency[next]!]! < frequencyCut; next++) {
        const i = byFrequency[next]!;
        if (k[i]! < knownnessMinimum) continue;
        if (isB[i]) calledBRight++;
        else calledBWrong++;
      }
      const agreed = belowAgreed + calledBRight + aboveNotB - calledBWrong;
      if (agreed > best.agreed) best = { knownnessMinimum, frequencyCut, agreed };
    }
  }
  return best;
}

function heldOut(isB: readonly boolean[], calledBWithout: (held: number, fit: number[]) => boolean): number {
  const all = isB.map((_, i) => i);
  let agreed = 0;
  for (const held of all) if (calledBWithout(held, all.filter((i) => i !== held)) === isB[held]) agreed++;
  return all.length === 0 ? 0 : agreed / all.length;
}

export function compareSignals(marks: readonly MarkedWord[]): SignalComparison {
  const isB = marks.map((m) => m.mark === "bonus");
  const k = marks.map((m) => m.knownness);
  const f = marks.map((m) => m.frequency ?? -Infinity);
  const all = marks.map((_, i) => i);
  const share = (agreed: number) => (marks.length === 0 ? 0 : agreed / marks.length);

  const single = (values: number[]): SignalCut => {
    const fitted = fitCut(values, isB, all);
    return {
      cut: fitted.cut,
      agreement: share(fitted.agreed),
      heldOut: heldOut(isB, (held, fit) => values[held]! < fitCut(values, isB, fit).cut),
    };
  };
  const knownness = single(k);
  const fitted = fitCombined(k, f, isB, all);
  const combined = {
    knownnessMinimum: fitted.knownnessMinimum,
    frequencyCut: fitted.frequencyCut,
    agreement: share(fitted.agreed),
    heldOut: heldOut(isB, (held, fit) => {
      const rule = fitCombined(k, f, isB, fit);
      return k[held]! < rule.knownnessMinimum || f[held]! < rule.frequencyCut;
    }),
  };
  return {
    knownness,
    frequency: single(f),
    combined,
    combinedOverKnownness: { agreement: combined.agreement - knownness.agreement, heldOut: combined.heldOut - knownness.heldOut },
  };
}

export interface PoolFamily {
  seedWord: string;
  rhymeKey: string;
  seedKnownness: number | null;
  answers: SittingAnswer[];
}

const puzzleWords = (seedWord: string, answers: readonly SittingAnswer[]): string =>
  [seedWord, ...answers.map((a) => a.word)].sort().join(" ");

/**
 * Not a scheduled Puzzle under another spelling of its key either: `expire` on AY R holds what `hire`
 * holds on AY ER.
 */
export function unscheduledPool(
  families: readonly PoolFamily[],
  days: readonly SittingDay[],
  lex: EchoLexicon,
): PoolFamily[] {
  const keys = new Set(days.map((d) => d.rhymeKey));
  const seeds = new Set(days.map((d) => d.seedWord));
  const puzzles = new Set(days.map((d) => puzzleWords(d.seedWord, d.answers)));
  const scheduled = days.map((d) => asEchoPuzzle(d.date, d));
  return families.filter(
    (f) =>
      !keys.has(f.rhymeKey) &&
      !seeds.has(f.seedWord) &&
      !puzzles.has(puzzleWords(f.seedWord, f.answers)) &&
      !testEcho(asEchoPuzzle("", f), scheduled, lex).echo,
  );
}

const asEchoPuzzle = (date: string, p: { seedWord: string; rhymeKey: string; answers: readonly SittingAnswer[] }): EchoPuzzle => ({
  date,
  seedWord: p.seedWord,
  rhymeKey: p.rhymeKey,
  answers: p.answers.map((a) => a.word),
});

export interface ConsequenceContext {
  days: readonly SittingDay[];
  pool: readonly PoolFamily[];
}

export interface DayAtLines {
  date: string;
  week: number;
  seedWord: string;
  rhymeKey: string;
  seedKnownness: number | null;
  answerCount: number;
  difficulty: number;
}

/** Only today's Answers are measured, so a Tier can change in this direction alone. */
export interface AnswerToBonus {
  word: string;
  knownness: number;
}

/** A day merely under the band's floor is kept, since it grows back as play promotes Bonus Words (#280). */
export const REPLACE_DAY_UNDER = 10;

export interface Consequences {
  answersToBonus: AnswerToBonus[];
  days: DayAtLines[];
  daysUnderBand: DayAtLines[];
  daysToReplace: DayAtLines[];
  seedWordsBelowLine: DayAtLines[];
  difficultyZero: DayAtLines[];
  weeksOutOfRamp: number[];
  replacements: { date: string; seedWord: string; candidates: string[] }[];
}

export interface ConsequenceOptions {
  scoring: ScoringConfig;
  replacementsPerDay: number;
  replacementMinAnswers: number;
}

export const DEFAULT_CONSEQUENCE_OPTIONS: ConsequenceOptions = {
  scoring: DEFAULT_SCORING_CONFIG,
  replacementsPerDay: 5,
  replacementMinAnswers: DEFAULT_PLAYABLE_BAND.min,
};

const scoringAt = (lines: Lines, scoring: ScoringConfig): ScoringConfig => ({ ...scoring, rareKnownnessCutoff: lines.rareLine });

/**
 * `answer-rare` moves to sit between the lines, so it reads as the Answer line itself. The other
 * sentinels lie outside any line the sitting places.
 */
function valueAt(knownness: number, lines: Lines): number {
  return verdictForValue(knownness) === "answer-rare" ? lines.answerLine : knownness;
}

function tierAt(knownness: number | null, lines: Lines): Tier {
  return knownness === null ? "bonus" : tierFor(valueAt(knownness, lines), lines.answerLine);
}

function measureAt(answers: readonly SittingAnswer[], lines: Lines, scoring: ScoringConfig): PuzzleFacts {
  const kept = answers
    .filter((a) => tierAt(a.knownness, lines) === "answer")
    .map((a) => ({ length: a.length, knownness: valueAt(a.knownness!, lines) }));
  return measureAnswers(kept, scoringAt(lines, scoring));
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
};

export function consequencesAt(
  lines: Lines,
  context: ConsequenceContext,
  opts: ConsequenceOptions = DEFAULT_CONSEQUENCE_OPTIONS,
): Consequences {
  const days: DayAtLines[] = context.days.map((d) => {
    const facts = measureAt(d.answers, lines, opts.scoring);
    return {
      date: d.date,
      week: d.week,
      seedWord: d.seedWord,
      rhymeKey: d.rhymeKey,
      seedKnownness: d.seedKnownness,
      answerCount: facts.answerCount,
      difficulty: facts.difficulty,
    };
  });

  const toBonus = new Map<string, AnswerToBonus>();
  for (const d of context.days) {
    for (const a of d.answers) {
      if (a.knownness === null || toBonus.has(a.word)) continue;
      if (tierAt(a.knownness, lines) === "bonus") toBonus.set(a.word, { word: a.word, knownness: a.knownness });
    }
  }

  const byWeek = new Map<number, DayAtLines[]>();
  for (const d of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    const week = byWeek.get(d.week) ?? [];
    week.push(d);
    byWeek.set(d.week, week);
  }
  const weeksOutOfRamp = [...byWeek]
    .filter(([, week]) => week.some((d, i) => i > 0 && d.difficulty < week[i - 1]!.difficulty))
    .map(([week]) => week)
    .sort((a, b) => a - b);

  const daysToReplace = days.filter((d) => d.answerCount < REPLACE_DAY_UNDER);
  const pool = context.pool
    .filter((p) => tierAt(p.seedKnownness, lines) === "answer")
    .map((p) => ({ seedWord: p.seedWord, facts: measureAt(p.answers, lines, opts.scoring) }))
    .filter((p) => p.facts.answerCount >= opts.replacementMinAnswers);
  const replacements = daysToReplace.map((d) => {
    // The slot's place in the ramp: where its weekday's days sit at the new lines.
    const weekday = weekdayOf(d.date);
    const target = median(days.filter((o) => weekdayOf(o.date) === weekday).map((o) => o.difficulty));
    const candidates = [...pool]
      .sort((a, b) => Math.abs(a.facts.difficulty - target) - Math.abs(b.facts.difficulty - target) || a.seedWord.localeCompare(b.seedWord))
      .slice(0, opts.replacementsPerDay)
      .map((p) => p.seedWord);
    return { date: d.date, seedWord: d.seedWord, candidates };
  });

  return {
    answersToBonus: [...toBonus.values()].sort((a, b) => b.knownness - a.knownness || a.word.localeCompare(b.word)),
    days,
    daysUnderBand: days.filter((d) => d.answerCount < DEFAULT_PLAYABLE_BAND.min),
    daysToReplace,
    seedWordsBelowLine: days.filter((d) => tierAt(d.seedKnownness, lines) !== "answer"),
    difficultyZero: days.filter((d) => d.difficulty === 0),
    weeksOutOfRamp,
    replacements,
  };
}
