/**
 * The Unconfirmed Rhymes (ADR-0017 amended, ADR-0011 amended 2026-10-14). Not a
 * reading and not a Tier: a line belongs to the word aimed at one Rhyme Key, so
 * `clique` listed for `trick` still scores for `week`.
 *
 *     clique judge:claude-sonnet-4-5 overrule high IH K
 *     <word> <writer>                <ruling> <confidence> <rhyme key>
 *
 * The Rhyme Key runs to the end of the line, since it contains spaces. A
 * malformed line is dropped and reported: an unattended job writes the file, and
 * a build that refused one bad line would stay broken with nobody to mend it.
 */

import { normaliseWord } from "./cmudict.ts";
import { isRhymeKeyShape } from "./declines.ts";
import type { RhymeKey } from "./phonology.ts";

/** Which row of ADR-0017's table made the line, named for what the game knew. */
export type UnconfirmedRuling = "missing-reading" | "overrule";

/** How sure the Judge said it was. Its own figure, never the word's difficulty. */
export type JudgeConfidence = "high" | "medium" | "low";

const RULINGS: readonly UnconfirmedRuling[] = ["missing-reading", "overrule"];
const CONFIDENCES: readonly JudgeConfidence[] = ["high", "medium", "low"];

export interface UnconfirmedRhyme {
  word: string;
  rhymeKey: RhymeKey;
  /** Who wrote the line: one token, such as `judge:<model id>`. */
  writer: string;
  ruling: UnconfirmedRuling;
  confidence: JudgeConfidence;
}

/** A single token: no whitespace, and no `#`, which would start a comment. */
const TOKEN = /^[^\s#]+$/;

/** One newline-terminated line, the word normalised. A multi-token writer or a malformed key throws: it would not read back. */
export function serialiseUnconfirmedRhyme(entry: UnconfirmedRhyme): string {
  const rhymeKey = entry.rhymeKey.trim();
  if (!TOKEN.test(entry.writer)) {
    throw new Error(`Unconfirmed Rhyme writer "${entry.writer}" must be one token with no "#".`);
  }
  if (!isRhymeKeyShape(rhymeKey)) {
    throw new Error(`Unconfirmed Rhyme key "${entry.rhymeKey}" is not spelled like a Rhyme Key.`);
  }
  return `${normaliseWord(entry.word)} ${entry.writer} ${entry.ruling} ${entry.confidence} ${rhymeKey}\n`;
}

export interface ParsedUnconfirmedRhymes {
  entries: UnconfirmedRhyme[];
  /** Every line that did not read, as written, so the build can name it. */
  malformed: string[];
}

/** Parse the list. See the module comment for why a bad line is dropped. */
export function parseUnconfirmedRhymes(text: string): ParsedUnconfirmedRhymes {
  const entries: UnconfirmedRhyme[] = [];
  const malformed: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0]!.trim();
    if (line === "") continue;
    const [word, writer, ruling, confidence, ...key] = line.split(/\s+/);
    const rhymeKey = key.join(" ");
    if (
      word === undefined ||
      writer === undefined ||
      !(RULINGS as readonly string[]).includes(ruling ?? "") ||
      !(CONFIDENCES as readonly string[]).includes(confidence ?? "") ||
      !isRhymeKeyShape(rhymeKey)
    ) {
      malformed.push(line);
      continue;
    }
    entries.push({
      word: normaliseWord(word),
      rhymeKey,
      writer,
      ruling: ruling as UnconfirmedRuling,
      confidence: confidence as JudgeConfidence,
    });
  }
  return { entries, malformed };
}

/** The list as the build applied it, so the build can say what it dropped. */
export interface AppliedUnconfirmedRhymes {
  /** The lines that stand: accepted without Points on their key. */
  kept: UnconfirmedRhyme[];
  /** Lines whose word now rhymes on its key by itself, as confirming by the ordinary add makes it; the build drops them. */
  stale: UnconfirmedRhyme[];
  /** Lines whose word has a Demotion: the editor's ruling beats the Judge's, and the player gets the Demotion's reason. */
  demoted: UnconfirmedRhyme[];
  /** Lines that did not read, as written. */
  malformed: string[];
}

/** What the build knows that decides whether a line still stands. */
export interface UnconfirmedRhymeContext {
  /** The index's own rhyme rule over the built data, so it is never restated. */
  rhymesByItself: (word: string, rhymeKey: RhymeKey) => boolean;
  /** Every word the demotion list names. */
  demotedWords: ReadonlySet<string>;
}

/** Parse the list over finished readings, setting aside lines a Demotion overrules and lines gone stale. */
export function applyUnconfirmedRhymes(
  text: string,
  { rhymesByItself, demotedWords }: UnconfirmedRhymeContext,
): AppliedUnconfirmedRhymes {
  const { entries, malformed } = parseUnconfirmedRhymes(text);
  const kept: UnconfirmedRhyme[] = [];
  const stale: UnconfirmedRhyme[] = [];
  const demoted: UnconfirmedRhyme[] = [];
  for (const entry of entries) {
    if (demotedWords.has(entry.word)) demoted.push(entry);
    else if (rhymesByItself(entry.word, entry.rhymeKey)) stale.push(entry);
    else kept.push(entry);
  }
  return { kept, stale, demoted, malformed };
}

/** Word to the Rhyme Keys it is listed for: the shape adjudication reads. */
export function unconfirmedKeysByWord(entries: readonly UnconfirmedRhyme[]): Map<string, RhymeKey[]> {
  const byWord = new Map<string, RhymeKey[]>();
  for (const { word, rhymeKey } of entries) {
    const keys = byWord.get(word) ?? [];
    if (!keys.includes(rhymeKey)) keys.push(rhymeKey);
    byWord.set(word, keys);
  }
  return byWord;
}

/** A scheduled day whose Seed Word the list holds, and the keys it is listed for. */
export interface ListedSeedWord {
  date: string;
  seed: string;
  listedFor: RhymeKey[];
}

/**
 * Scheduled days whose Seed Word is listed, on any key. A listed Seed Word would
 * make the other family's words accepted guesses on its day, since a Rhyme holds
 * both ways (ADR-0012 amended). Reported, not repaired: which side gives way is
 * the editor's ruling.
 */
export function listedSeedWords(
  days: readonly { date: string; seed: string }[],
  entries: readonly UnconfirmedRhyme[],
): ListedSeedWord[] {
  const byWord = unconfirmedKeysByWord(entries);
  const listed: ListedSeedWord[] = [];
  for (const { date, seed } of days) {
    const keys = byWord.get(normaliseWord(seed));
    if (keys !== undefined) listed.push({ date, seed, listedFor: keys });
  }
  return listed;
}

/** The list without one word's lines on one key, all else kept as written: what a Decline does to an Unconfirmed Rhyme. */
export function withoutUnconfirmed(text: string, word: string, rhymeKey: RhymeKey): { text: string; removed: number } {
  const target = normaliseWord(word);
  let removed = 0;
  const kept = text.split(/(?<=\n)/).filter((raw) => {
    const { entries } = parseUnconfirmedRhymes(raw);
    const hit = entries.length === 1 && entries[0]!.word === target && entries[0]!.rhymeKey === rhymeKey;
    if (hit) removed += 1;
    return !hit;
  });
  return { text: kept.join(""), removed };
}
