/**
 * The Echo test (ADR-0008 amended 2026-11-12). A matter for the Schedule alone,
 * so it reads Puzzles and never a single Seed Word. It reports and never acts:
 * which day keeps its place is a person's call.
 */

import { PREFIX_SPELLINGS, SUFFIX_RULES } from "./affixes.ts";
import type { Derivation } from "./derivation.ts";
import type { RhymeKey } from "./phonology.ts";
import type { RhymeIndex } from "./rhymeIndex.ts";
import type { ScheduleDay } from "./schedule.ts";

/** `answers` leaves out the Seed Word, which is given and not found. */
export interface EchoPuzzle {
  date: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  answers: readonly string[];
}

/** What the test asks of the Rhyme Index. `RhymeIndex` is one. */
export interface EchoLexicon {
  derivation: Derivation;
  hasWord(word: string): boolean;
  rhymeKeysOf(word: string): RhymeKey[];
}

/** A day an Echo gives back, and the share of the Echo's Answers derived from its words. */
export interface EchoedDay {
  date: string;
  seedWord: string;
  rhymeKey: RhymeKey;
  share: number;
}

export interface EchoTest {
  echo: boolean;
  /** The Answers derived from nothing, under the Echo test's reading of derived. */
  native: string[];
  /** The share of Answers derived from words in other scheduled Puzzles, each counted once. */
  share: number;
  /** The days those words are in, the largest share first. */
  echoed: EchoedDay[];
}

/** The shortest part a compound is split into: two letters admits `ad`, `it` and the word list's junk. */
const MIN_COMPOUND_PART = 3;

/**
 * The words `word` is derived from under the Echo test's wide reading (ADR-0008
 * amended 2026-11-12); empty for a native word. Beyond the build detector's
 * reading it counts a configured suffix (`essentially`), which the detector
 * deliberately does not, and a compound whose last part is derived
 * (`shellshocked`). Both parts must be words, so `carpet` is never `car` + `pet`.
 */
export function derivedFrom(word: string, lex: EchoLexicon): string[] {
  const w = word.toLowerCase();
  const own = directStems(w, lex);
  if (own.length > 0) return own;
  for (let i = MIN_COMPOUND_PART; i <= w.length - MIN_COMPOUND_PART; i++) {
    const head = w.slice(0, i);
    const tail = w.slice(i);
    if (!lex.hasWord(head) || !lex.hasWord(tail)) continue;
    const stems = directStems(tail, lex);
    if (stems.length > 0) return stems;
  }
  return [];
}

/** The stems of `w` as an inflection, a prefixed form or a suffixed form, without splitting a compound. */
function directStems(w: string, lex: EchoLexicon): string[] {
  const stems = new Set<string>();
  const inflectionStems = (form: string) =>
    lex.derivation.lemmaCandidates(form).filter((base) => base !== form && lex.hasWord(base));

  for (const base of inflectionStems(w)) stems.add(base);
  // As `Derivation#isDerived` reads a prefix: on a word, or on an inflection of one.
  for (const prefix of PREFIX_SPELLINGS) {
    if (!w.startsWith(prefix)) continue;
    const base = w.slice(prefix.length);
    if (base.length < 2) continue;
    if (lex.hasWord(base)) stems.add(base);
    else for (const lemma of inflectionStems(base)) stems.add(lemma);
  }
  for (const rule of SUFFIX_RULES) {
    for (const stem of rule.stemsOf(w)) if (lex.hasWord(stem)) stems.add(stem);
  }
  return [...stems];
}

/** A Puzzle as the words it holds, the Seed Word with its Answers, as the one-place check compares them. */
const puzzleWords = (p: EchoPuzzle): string => [p.seedWord, ...p.answers].sort().join(" ");

/** Whether `puzzle` is an Echo of the `others`, which are the other scheduled Puzzles. */
export function testEcho(puzzle: EchoPuzzle, others: readonly EchoPuzzle[], lex: EchoLexicon): EchoTest {
  // Another day on this key, or another spelling of it, is this Puzzle again:
  // an appending Normalisation can file one family under two key spellings.
  const own = puzzleWords(puzzle);
  const daysOn = new Map<RhymeKey, EchoPuzzle[]>();
  for (const other of others) {
    if (other.rhymeKey === puzzle.rhymeKey || puzzleWords(other) === own) continue;
    daysOn.set(other.rhymeKey, [...(daysOn.get(other.rhymeKey) ?? []), other]);
  }

  const native: string[] = [];
  let restated = 0;
  const supplied = new Map<EchoPuzzle, number>();
  for (const answer of puzzle.answers) {
    const stems = derivedFrom(answer, lex);
    if (stems.length === 0) {
      native.push(answer);
      continue;
    }
    const days = new Set(stems.flatMap((s) => lex.rhymeKeysOf(s)).flatMap((k) => daysOn.get(k) ?? []));
    if (days.size === 0) continue;
    restated++;
    for (const day of days) supplied.set(day, (supplied.get(day) ?? 0) + 1);
  }

  const count = puzzle.answers.length;
  const share = count === 0 ? 0 : restated / count;
  const echoed = [...supplied]
    .map(([day, n]) => ({ date: day.date, seedWord: day.seedWord, rhymeKey: day.rhymeKey, share: n / count }))
    .sort((a, b) => b.share - a.share || a.date.localeCompare(b.date));
  return { echo: native.length === 0 && share > 0.5, native, share, echoed };
}

/** A Puzzle found to be an Echo, with what it echoes. */
export type Echo = EchoPuzzle & EchoTest;

/** Every Echo among `puzzles`, each tested against all the others, in the order given. */
export function echoesIn(puzzles: readonly EchoPuzzle[], lex: EchoLexicon): Echo[] {
  return puzzles
    .map((p) => ({ ...p, ...testEcho(p, puzzles.filter((o) => o !== p), lex) }))
    .filter((t) => t.echo);
}

/** A day that does not pin is no Puzzle and is left out: Continuity reports it. */
export function schedulePuzzles(days: readonly ScheduleDay[], index: RhymeIndex): EchoPuzzle[] {
  return days.flatMap(({ date, seed, rhymeKey }) => {
    try {
      const answers = index.buildPuzzle(index.pinSeed(seed, rhymeKey)).answers.map((a) => a.word);
      return [{ date, seedWord: seed, rhymeKey, answers }];
    } catch {
      return [];
    }
  });
}

/** Echoes among days holding a place: from `lapStart` on, since a spare never comes round. */
export function scheduleEchoes(days: readonly ScheduleDay[], index: RhymeIndex, lapStart?: string): Echo[] {
  const placed = days.filter((d) => lapStart === undefined || d.date >= lapStart);
  return echoesIn(schedulePuzzles(placed, index), index);
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

/**
 * As terminal lines. A change passes `joining` (the days it adds or swaps in) and
 * `before` (the Echoes before it), so the lines say which Echoes are its doing.
 */
export function echoLines(
  echoes: readonly Echo[],
  change: { joining: readonly string[]; before: readonly Echo[] } = { joining: [], before: [] },
): string[] {
  if (echoes.length === 0) return ["Echoes: no scheduled day echoes another."];
  const joins = new Set(change.joining);
  // Known by its Seed Word and Rhyme Key, since growing the Schedule moves the
  // rest of the lap to later dates.
  const pair = (e: Echo) => `${e.seedWord}|${e.rhymeKey}`;
  const already = new Set(change.before.map(pair));
  const lines = [
    `Echoes: ${echoes.length} scheduled day(s) have no native Answer and give back more than half their Answers from other days.`,
  ];
  for (const e of echoes) {
    const from = e.echoed.map((d) => `${d.seedWord} ${d.date} ${percent(d.share)}`).join(", ");
    const why = joins.has(e.date)
      ? " (joining)"
      : !already.has(pair(e)) && e.echoed.some((d) => joins.has(d.date))
        ? " (made an Echo by a day joining)"
        : "";
    lines.push(`  ${e.date} ${e.seedWord} on ${e.rhymeKey}: ${percent(e.share)} restated, from ${from}${why}`);
  }
  return lines;
}
