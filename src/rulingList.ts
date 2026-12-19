/**
 * The Batch's ruling list: every item a Batch puts to the maintainer after its
 * last model call, what is shown for each, and how what they type is read. Each
 * kind of item has its own prompt and parser, and a parser returns only the
 * Decisions its kind can make. Nothing here calls a model or touches a file.
 */

import type { UndecidedRhyme, UntieredWord, WrittenInAnswer } from "./batch.ts";
import type { DemotionReason } from "./demotions.ts";
import { agreementOver, phonemesOf, readingReachesKey, type Agreement, type TierAnswer, type TierRuling } from "./judge.ts";
import type { AppendedGroup, ListedAnswer } from "./noFalseAccepts.ts";
import { isVowelSound, type Pronunciation, type RhymeKey } from "./phonology.ts";
import { isGeneratedVariantOf } from "./rhymeIndex.ts";

// ---- the maintainer's ruling ---------------------------------------------------

/**
 * A reading shown when ruling on a word: one the game holds, one Normalisation
 * appended, or one only Wiktionary has (ARPABET before Normalisation, which the
 * build applies to whatever is written). An appended reading is never written as
 * a source line, because the build makes it again while a reading in `madeFrom` is
 * kept; leaving it out of such a keep takes a Normalisation Exception.
 */
export interface ShownReading {
  reading: Pronunciation;
  from: "game" | "normalisation" | "wiktionary";
  /** The earlier readings of the word an appended reading was made from. Only on `normalisation`. */
  madeFrom?: Pronunciation[];
}

/** The game's readings as the index holds them, then each of Wiktionary's the game lacks, once. */
export function shownReadings(
  game: readonly { pronunciation: Pronunciation; generated: boolean }[],
  wiktionary: readonly Pronunciation[],
): ShownReading[] {
  const out: ShownReading[] = game.map((g, i) => g.generated
    ? {
        reading: [...g.pronunciation],
        from: "normalisation",
        madeFrom: game.slice(0, i).filter((earlier) => isGeneratedVariantOf(g.pronunciation, earlier.pronunciation)).map((earlier) => [...earlier.pronunciation]),
      }
    : { reading: [...g.pronunciation], from: "game" });
  const seen = new Set(out.map((s) => s.reading.join(" ")));
  for (const reading of wiktionary) {
    const spelling = reading.join(" ");
    if (seen.has(spelling)) continue;
    seen.add(spelling);
    out.push({ reading: [...reading], from: "wiktionary" });
  }
  return out;
}

/**
 * What the maintainer decided about an item. A keep's `readings` leave out the
 * appended ones the build makes again, and its `excepted` are those left out that
 * the build would still make, each written as a Normalisation Exception. `leave`
 * writes nothing and keeps the word as it is; `unruled` is an item skipped.
 */
export type Decision =
  | { kind: "correction"; reading: Pronunciation }
  | { kind: "keep"; readings: Pronunciation[]; excepted?: Pronunciation[] }
  | { kind: "demotion"; reason: DemotionReason }
  | { kind: "leave" }
  | { kind: "confirm"; reading: Pronunciation }
  | { kind: "decline" }
  | { kind: "tier"; tier: TierAnswer }
  | { kind: "unruled" };

/**
 * One item of the ruling list: a hunted Answer the Judge doubts, a day's group of
 * Answers only Normalisation puts on the key (each ruled as a hunted Answer is), a
 * rhyme the Judge left undecided, or a written-in word to Tier, with no knownness
 * or with one that makes it an Answer.
 */
export type RulingItem =
  | { kind: "hunted"; listed: ListedAnswer }
  | { kind: "appended-group"; group: AppendedGroup }
  | { kind: "undecided"; rhyme: UndecidedRhyme }
  | { kind: "tier"; untiered: UntieredWord; judge?: TierRuling }
  | { kind: "written-in-answer"; written: WrittenInAnswer };

/** One command a line: what is typed, padded, then its effect. */
const commandLine = (typed: string, effect: string): string => `  ${typed.padEnd(20)} ${effect}`;

const spelt = (reading: Pronunciation): string => reading.join(" ");

/** What an appended reading's line says after it: which numbers it was made from, and what leaving it out does. */
function appendedNote(appended: ShownReading, shown: readonly ShownReading[]): string {
  const sources = (appended.madeFrom ?? []).map((source) => shown.findIndex((s) => spelt(s.reading) === spelt(source)) + 1);
  return sources.length
    ? `  (appended by Normalisation to ${sources.join(" and ")}: keep ${sources.join(" or ")} without it and a Normalisation Exception is written for it)`
    : "  (appended by Normalisation)";
}

/** The readings by who holds them, numbered, appended ones marked, then each command `parseDecision` reads with its effect. */
export function rulingPrompt(shown: readonly ShownReading[]): string[] {
  const lines = shown.map((s, i) => ({
    from: s.from,
    text: `  ${i + 1}. ${s.reading.join(" ")}${s.from === "normalisation" ? appendedNote(s, shown) : ""}`,
  }));
  const game = lines.filter((l) => l.from !== "wiktionary").map((l) => l.text);
  const wiktionary = lines.filter((l) => l.from === "wiktionary").map((l) => l.text);
  const readings = !shown.length
    ? ["Readings you can pick: none (the game and Wiktionary have none), so a correction must be typed."]
    : [
        ...(game.length ? ["The game's readings of this word (ARPAbet):", ...game] : ["The game holds no reading of this word."]),
        ...(wiktionary.length ? ["Wiktionary's readings the game lacks, which you can add:", ...wiktionary] : ["Wiktionary's readings the game lacks: none."]),
      ];
  return [
    ...readings,
    "Waiting for your ruling on this word. Type one of these and press Enter:",
    ...(shown.length
      ? [
          commandLine("k <n> <n> ...", `keep only the readings numbered, e.g. k ${shown.length > 1 ? "1 2" : "1"} (every other reading goes)`),
          commandLine("k <n> ... <ARPAbet>", "keep those and add one you type, e.g. k 1 K AE1 T"),
          commandLine("c <n>", "correct the reading to number <n> alone, e.g. c 1 (it replaces every reading)"),
        ]
      : []),
    commandLine("c <ARPAbet>", "correct the reading to one you type, e.g. c K AE1 T (it replaces every reading)"),
    commandLine("d", "demote it as a name (the player is told it is a name)"),
    commandLine("d word", "demote it as not a word (the player is told it is not a word)"),
    commandLine("l", "leave it scored, as the game has it"),
    commandLine("s", "skip it: it stays scored unruled, and the day fails its No False Accepts gate"),
  ];
}

/** The reading numbered `n` in the list shown, or null when there is none. */
function numberedReading(shown: readonly ShownReading[], n: string): Pronunciation | null {
  const reading = /^\d+$/.test(n) ? shown[Number(n) - 1]?.reading : undefined;
  return reading ? [...reading] : null;
}

/**
 * `k <n> <n> ... [<ARPAbet>]`: at least one number, since a reading typed alone is
 * a correction. An appended reading can be kept only beside a reading it was made
 * from, or nothing would make it. Left out, it is excepted when the build would
 * make it again: when its source is kept, or is itself being excepted here.
 */
function keepOf(args: readonly string[], shown: readonly ShownReading[]): Decision | null {
  const firstTyped = args.findIndex((a) => !/^\d+$/.test(a));
  const numbers = firstTyped === -1 ? args : args.slice(0, firstTyped);
  if (!numbers.length || numbers.some((n) => !numberedReading(shown, n))) return null;
  const typed = firstTyped === -1 ? null : phonemesOf(args.slice(firstTyped).join(" "));
  if (firstTyped !== -1 && !typed) return null;
  // A reading typed out that is one of those shown is that reading's number.
  const typedAt = typed ? shown.findIndex((s) => spelt(s.reading) === spelt(typed)) : -1;
  const places = [...numbers.map(Number), ...(typedAt === -1 ? [] : [typedAt + 1])];
  const kept = [...new Set(places)].sort((a, b) => a - b).map((n) => shown[n - 1]!);
  const isKept = (reading: Pronunciation) => kept.some((k) => spelt(k.reading) === spelt(reading));
  const appendedKept = kept.filter((s) => s.from === "normalisation");
  if (appendedKept.some((s) => !(s.madeFrom ?? []).some(isKept))) return null;

  const readings = kept.filter((s) => s.from !== "normalisation").map((s) => [...s.reading]);
  if (typed && typedAt === -1) readings.push(typed);

  // In the order shown, so a reading appended to an appended reading meets its source already decided.
  const excepted: Pronunciation[] = [];
  const madeAgain = (reading: Pronunciation) => isKept(reading) || excepted.some((e) => spelt(e) === spelt(reading));
  for (const s of shown) {
    if (s.from === "normalisation" && !isKept(s.reading) && (s.madeFrom ?? []).some(madeAgain)) excepted.push([...s.reading]);
  }
  return { kind: "keep", readings, ...(excepted.length ? { excepted } : {}) };
}

/**
 * `k <n> ...` keeps the numbered readings, `c <n>` or `c <ARPAbet>` corrects to one
 * (not to an appended one), `d` demotes as a name and `d word` as not a word, `l`
 * leaves it, `s` skips it. Null when it does not read: ask again, write nothing.
 */
export function parseDecision(input: string, shown: readonly ShownReading[]): Decision | null {
  const [command, ...rest] = input.trim().split(/\s+/);
  const arg = rest.join(" ");
  switch (command?.toLowerCase()) {
    case "k":
      return keepOf(rest, shown);
    case "c": {
      if (/^\d+$/.test(arg)) {
        // Not to a reading Normalisation appended: alone, it would be kept without a reading it was made from.
        const reading = shown[Number(arg) - 1]?.from === "normalisation" ? null : numberedReading(shown, arg);
        return reading ? { kind: "correction", reading } : null;
      }
      const reading = phonemesOf(arg);
      return reading ? { kind: "correction", reading } : null;
    }
    case "d":
      return arg === "" || arg === "name" ? { kind: "demotion", reason: "proper-noun" } : arg === "word" ? { kind: "demotion", reason: "not-a-known-word" } : null;
    case "l":
      return rest.length ? null : { kind: "leave" };
    case "s":
      return rest.length ? null : { kind: "unruled" };
    default:
      return null;
  }
}

// ---- a rhyme the Judge left undecided ------------------------------------------

const KNEW: Record<UndecidedRhyme["knew"], (key: RhymeKey) => string> = {
  "missing-reading": () => "the game has no reading of it (a Missing Reading)",
  overrule: (key) => `the game's readings miss /${key}/ (an Overrule)`,
};

/**
 * The reading confirming may write: one that reaches the key once Normalisation has
 * read it, as the Judge's own must to land. One that misses would leave the word no
 * Rhyme on the key it was confirmed for.
 */
const confirmable = (reading: Pronunciation | null, key: RhymeKey): Pronunciation | null =>
  reading && readingReachesKey(reading.join(" "), key) ? [...reading] : null;

/** A reading whose Rhyme Key is `key`: the key said as a word, its first vowel stressed. */
const keyAsReading = (key: RhymeKey): string => {
  let stressed = false;
  return key.split(" ").map((sound) => {
    if (!isVowelSound(sound)) return sound;
    const mark = stressed ? "0" : "1";
    stressed = true;
    return sound + mark;
  }).join(" ");
};

/**
 * What the Judge ruled and what the game knew, its reading and reasoning, then the
 * commands. Confirming the Judge's reading is offered only when it reaches the key.
 * The letters differ from a hunted Answer's, so a `d` meant for a Demotion never
 * declines here.
 */
export function undecidedPrompt(rhyme: UndecidedRhyme): string[] {
  const { word, rhymeKey: key } = rhyme;
  const reading = confirmable(rhyme.reading, key);
  const heard = rhyme.heard ?? "none given";
  return [
    `The Judge ruled it a Rhyme at ${rhyme.confidence} confidence, and nothing landed: ${KNEW[rhyme.knew](key)}.`,
    reading ? `  The Judge's reading: ${heard}` : `  The Judge's reading: ${heard}, which misses /${key}/, so confirming needs a reading typed`,
    `  The Judge's reasoning: ${rhyme.why}`,
    "Waiting for your ruling on this rhyme. Type one of these and press Enter:",
    ...(reading
      ? [
          commandLine("y", `confirm it: ${reading.join(" ")} is written beside the word's readings, so it rhymes on /${key}/ from then on`),
          commandLine("y <ARPAbet>", `confirm it with a reading you type instead, e.g. y ${reading.join(" ")} (written beside the word's readings)`),
        ]
      : [commandLine("y <ARPAbet>", `confirm it with a reading you type, e.g. y ${keyAsReading(key)} (written beside the word's readings)`)]),
    commandLine("n", `decline it: a Decline is recorded for ${word} on /${key}/, so it is not raised again`),
    commandLine("s", "skip it: nothing is written, and the run report lists it"),
  ];
}

/** `y` or `y <ARPAbet>` confirms, `n` declines, `s` skips. Null when it does not read or misses the key. */
export function parseUndecided(input: string, rhyme: UndecidedRhyme): Decision | null {
  const [command, ...rest] = input.trim().split(/\s+/);
  switch (command?.toLowerCase()) {
    case "y": {
      const reading = confirmable(rest.length ? phonemesOf(rest.join(" ")) : rhyme.reading, rhyme.rhymeKey);
      return reading ? { kind: "confirm", reading } : null;
    }
    case "n":
      return rest.length ? null : { kind: "decline" };
    case "s":
      return rest.length ? null : { kind: "unruled" };
    default:
      return null;
  }
}

// ---- a written-in word with no knownness ---------------------------------------

/**
 * The Retrieval question (ADR-0015) naming the Seed Word, with the Judge's answer
 * and confidence when it was asked. That answer is only a default: Enter accepts
 * it, and nothing is written until the maintainer rules. The letters differ from
 * the other items', so a `d` or `y` meant for one never Tiers here.
 */
export function tierPrompt(untiered: UntieredWord, judge?: TierRuling): string[] {
  const effect: Record<TierAnswer, string> = {
    answer: "Answer: a Tier verdict is written to data/tier-overrides.csv, so it scores from the next build",
    bonus: "Bonus Word: a Tier verdict is written to data/tier-overrides.csv, so it stays accepted and unscored",
  };
  const proposed = judgeDefault(judge);
  return [
    "Nothing measures how well known it is, so it is a Bonus Word until you Tier it.",
    `Would an ordinary player think of ${untiered.word} when hunting rhymes for ${untiered.seedWord}?`,
    ...(!judge ? []
      : proposed ? [`The Judge's answer: ${TIER_NAME[proposed]}, at ${judge.confidence} confidence: ${judge.why}`]
      : ["The Judge's answer: none it could read, so there is nothing to accept with Enter."]),
    "Waiting for your Tier ruling on this word. Type one of these and press Enter:",
    ...(proposed ? [commandLine("Enter", `accept the Judge's answer, ${effect[proposed]}`)] : []),
    commandLine("a", effect.answer),
    commandLine("b", effect.bonus),
    commandLine("s", "skip it: nothing is written, and the run report lists it"),
  ];
}

const TIER_NAME: Record<TierAnswer, string> = { answer: "Answer", bonus: "Bonus Word" };

/** The Tier the Judge's answer fills in, or null when it gave none that reads. */
const judgeDefault = (judge: TierRuling | undefined): TierAnswer | null =>
  judge && judge.verdict !== "no-ruling" ? judge.verdict : null;

/** `a` Answer, `b` Bonus Word, `s` skip, Enter alone for the Judge's answer. Null when it does not read. */
export function parseTier(input: string, judge?: TierRuling): Decision | null {
  switch (input.trim().toLowerCase()) {
    case "": {
      const proposed = judgeDefault(judge);
      return proposed ? { kind: "tier", tier: proposed } : null;
    }
    case "a":
      return { kind: "tier", tier: "answer" };
    case "b":
      return { kind: "tier", tier: "bonus" };
    case "s":
      return { kind: "unruled" };
    default:
      return null;
  }
}

// ---- a written-in word that scores ---------------------------------------------

/**
 * Shows that the word scores with nobody having looked, then the Retrieval question.
 * Enter keeps the Tier it holds and writes nothing. The Judge is not asked: over the
 * maintainer's blind marks it called half the marked Answers Bonus Words.
 */
export function writtenInAnswerPrompt(written: WrittenInAnswer, answerLine: number): string[] {
  return [
    `Its knownness is ${written.knownness.toFixed(2)}, at or above the Answer line of ${answerLine.toFixed(2)}, ` +
    "so it scores as an Answer, and nobody has looked at it.",
    `Would an ordinary player think of ${written.word} when hunting rhymes for ${written.seedWord}?`,
    "Waiting for your Tier ruling on this word. Type one of these and press Enter:",
    commandLine("Enter", "keep it an Answer, as it is: nothing is written"),
    commandLine("a", "the same as Enter"),
    commandLine("b", "Bonus Word: an unlocked Tier verdict is written to data/tier-overrides.csv, so it stays accepted and unscored from the next build"),
  ];
}

/** Enter or `a` keeps it an Answer, writing nothing; `b` makes it a Bonus Word. Null when it does not read. */
export function parseWrittenInAnswer(input: string): Decision | null {
  switch (input.trim().toLowerCase()) {
    case "":
    case "a":
      return { kind: "leave" };
    case "b":
      return { kind: "tier", tier: "bonus" };
    default:
      return null;
  }
}

/** The maintainer's Tier rulings against the Judge's answers, for the run report. */
export interface TierAgreement extends Agreement {
  /** Every word put to the maintainer to Tier. */
  words: number;
}

/** Compared over words both answered; one skipped, or with no Judge answer, counts in `words` only. */
export function tierAgreement(settled: readonly { judge?: TierRuling; decision: Decision }[]): TierAgreement {
  const comparisons = settled.flatMap(({ judge, decision }) => {
    const proposed = judgeDefault(judge);
    return proposed && decision.kind === "tier" ? [{ confidence: judge!.confidence, agrees: decision.tier === proposed }] : [];
  });
  return { words: settled.length, ...agreementOver(comparisons) };
}
