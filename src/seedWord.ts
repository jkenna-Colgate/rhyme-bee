/**
 * The Seed Word test. A word can be a Seed Word on a Rhyme Key only if it is heard
 * one way (no other reading rhymes with a word the pinned one misses, ADR-0012
 * amended 2026-10-14), it is an Answer, and it is not an Unconfirmed Rhyme on any
 * key. It gates a word joining the Schedule and is not run at every build: the
 * readings it reads change only when a Normalisation or hand-written reading lands.
 */

import { normaliseWord } from "./cmudict.ts";
import { rankSeedWords } from "./curation.ts";
import type { RhymeKey } from "./phonology.ts";
import { matchingPronunciation, type RhymeIndex } from "./rhymeIndex.ts";
import type { ScheduleDay } from "./schedule.ts";
import { schwaTwinOf } from "./schwaTwins.ts";

/** The words one other reading rhymes with that the pinned reading does not. */
export interface StrayRhymes {
  rhymeKey: RhymeKey;
  words: string[];
}

export type SeedWordTest =
  | { passes: true }
  | { passes: false; reason: "not-heard-one-way"; strays: StrayRhymes[] }
  | { passes: false; reason: "not-an-answer"; knownness: number | null }
  | { passes: false; reason: "unconfirmed-rhyme" };

/** Run the test on `word` pinned to `rhymeKey`, reporting the first part it fails. */
export function testSeedWord(index: RhymeIndex, word: string, rhymeKey: RhymeKey): SeedWordTest {
  const strays = strayRhymes(index, word, rhymeKey);
  if (strays.length > 0) return { passes: false, reason: "not-heard-one-way", strays };
  const { tier, knownness } = index.tierOf(word);
  if (tier !== "answer") return { passes: false, reason: "not-an-answer", knownness };
  if (index.isUnconfirmedRhyme(word)) return { passes: false, reason: "unconfirmed-rhyme" };
  return { passes: true };
}

/**
 * The family's Seed Word: its best-ranked word (`chooseRepresentative`'s
 * order) that passes the test, or null when none does. A day whose Seed Word
 * fails goes here, keeping its Rhyme Key.
 */
export function seedWordFor(words: string[], index: RhymeIndex, rhymeKey: RhymeKey): string | null {
  return rankSeedWords(words, index, rhymeKey).find((w) => testSeedWord(index, w, rhymeKey).passes) ?? null;
}

/** Other readings' rhymes the pinned one misses, wherever the reading came from; a Schwa Twin reading takes nothing away (`fiction`). */
function strayRhymes(index: RhymeIndex, word: string, rhymeKey: RhymeKey): StrayRhymes[] {
  const strays: StrayRhymes[] = [];
  const asked = new Set<RhymeKey>([rhymeKey]);
  for (const other of index.rhymeKeysOf(word)) {
    // A Schwa Twin of a key already asked holds the same family, and saying
    // so twice would read as two readings where the player hears one.
    const twin = schwaTwinOf(other);
    if (asked.has(other) || (twin !== null && asked.has(twin))) continue;
    asked.add(other);
    const words = index
      .familyOf(other)
      .members.filter((m) => m.word !== word)
      .filter((m) => matchingPronunciation(rhymeKey, index.readingsOf(m.word).map((r) => r.pronunciation)) === null)
      .map((m) => m.word);
    if (words.length > 0) strays.push({ rhymeKey: other, words });
  }
  return strays;
}

/** One scheduled day's verdict as a sentence, and the word it would go to on failing (null when it passes or would be Free Play). */
export interface ScheduledSeedWordCheck {
  date: string;
  seed: string;
  rhymeKey: RhymeKey;
  passes: boolean;
  line: string;
  next: string | null;
}

/** Every scheduled day whose Seed Word is one of `words`, in Schedule order. */
export function daysSeededBy(days: readonly ScheduleDay[], words: readonly string[]): ScheduleDay[] {
  const asked = new Set(words.map(normaliseWord));
  return days.filter((day) => asked.has(normaliseWord(day.seed)));
}

/**
 * After a reading lands on a scheduled Seed Word, what each such day would become.
 * Writes nothing: the Seed Word run (`npm run seeds:test -- --write`) changes the
 * Schedule, on the repair path every day takes.
 */
export function checkScheduledSeedWords(
  days: readonly ScheduleDay[],
  index: RhymeIndex,
  words: readonly string[],
): ScheduledSeedWordCheck[] {
  return daysSeededBy(days, words).map(({ date, seed, rhymeKey }) => {
    const test = testSeedWord(index, seed, rhymeKey);
    const family = index.familyOf(rhymeKey).members.map((m) => m.word);
    return {
      date,
      seed,
      rhymeKey,
      passes: test.passes,
      line: seedWordTestLine(seed, rhymeKey, test),
      next: test.passes ? null : seedWordFor(family, index, rhymeKey),
    };
  });
}

/**
 * The test after readings were written for `written`, off the rebuilt index. Empty
 * when no written word is a scheduled Seed Word. Null when one is and the test
 * could not run: a verdict from the old index would be about a word that is gone.
 */
export function seedWordChecksAfterWrite(
  days: readonly ScheduleDay[],
  written: readonly string[],
  rebuilt: boolean,
  openIndex: () => RhymeIndex,
): ScheduledSeedWordCheck[] | null {
  if (daysSeededBy(days, written).length === 0) return [];
  if (!rebuilt) return null;
  try {
    return checkScheduledSeedWords(days, openIndex(), written);
  } catch {
    return null;
  }
}

/** As terminal lines, matching the Editor's Pass panel: each verdict, where a failing day would go, and the command. */
export function seedWordCheckLines(checks: readonly ScheduledSeedWordCheck[] | null): string[] {
  if (checks === null) {
    return ["A reading was written to a scheduled Seed Word, but the Seed Word test could not run on the rebuilt index. Run npm run build:index, then npm run seeds:test."];
  }
  return checks.map((check) => {
    const head = `${check.date}, Seed Word ${check.seed}: ${check.line}`;
    if (check.passes) return head;
    const next = check.next === null
      ? "No word of its family passes, so the day would be Free Play."
      : `The day would keep ${check.rhymeKey} and go to ${check.next}.`;
    return `${head} ${next} Run npm run seeds:test -- --write to write it.`;
  });
}

/** The test's verdict as one sentence, for the build, the once-now run and the Editor's Pass. */
export function seedWordTestLine(word: string, rhymeKey: RhymeKey, test: SeedWordTest): string {
  if (test.passes) return `${word} passes the Seed Word test on ${rhymeKey}.`;
  switch (test.reason) {
    case "not-heard-one-way": {
      const said = test.strays
        .map(({ rhymeKey: key, words }) => {
          const shown = words.slice(0, 5).join(", ");
          return `on ${key} it rhymes with ${words.length} word(s) ${rhymeKey} does not (${shown}${words.length > 5 ? ", ..." : ""})`;
        })
        .join("; ");
      return `${word} is not heard one way: ${said}.`;
    }
    case "not-an-answer":
      return `${word} is not an Answer (knownness ${test.knownness ?? "none"}).`;
    case "unconfirmed-rhyme":
      return `${word} is listed as an Unconfirmed Rhyme.`;
  }
}
