import { normaliseWord } from "./cmudict.ts";
import { isRhymeKeyShape } from "./declines.ts";
import type { RhymeKey } from "./phonology.ts";

export type UnconfirmedRuling = "missing-reading" | "overrule";

export type JudgeConfidence = "high" | "medium" | "low";

const RULINGS: readonly UnconfirmedRuling[] = ["missing-reading", "overrule"];
const CONFIDENCES: readonly JudgeConfidence[] = ["high", "medium", "low"];

export interface UnconfirmedRhyme {
  word: string;
  rhymeKey: RhymeKey;
  /** One token, such as `judge:<model id>`. */
  writer: string;
  ruling: UnconfirmedRuling;
  confidence: JudgeConfidence;
}

/** No whitespace, and no `#`, which would start a comment. */
const TOKEN = /^[^\s#]+$/;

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
  malformed: string[];
}

/**
 * A malformed line is dropped and reported: an unattended job writes the file, and a build that
 * refused one bad line would stay broken with nobody to mend it.
 */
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

export interface AppliedUnconfirmedRhymes {
  kept: UnconfirmedRhyme[];
  /** The word now rhymes on its key by itself, as confirming it by the ordinary add makes it. */
  stale: UnconfirmedRhyme[];
  /** The word has a Demotion: the editor's ruling beats the Judge's. */
  demoted: UnconfirmedRhyme[];
  malformed: string[];
}

export interface UnconfirmedRhymeContext {
  rhymesByItself: (word: string, rhymeKey: RhymeKey) => boolean;
  demotedWords: ReadonlySet<string>;
}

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

export function unconfirmedKeysByWord(entries: readonly UnconfirmedRhyme[]): Map<string, RhymeKey[]> {
  const byWord = new Map<string, RhymeKey[]>();
  for (const { word, rhymeKey } of entries) {
    const keys = byWord.get(word) ?? [];
    if (!keys.includes(rhymeKey)) keys.push(rhymeKey);
    byWord.set(word, keys);
  }
  return byWord;
}

export interface ListedSeedWord {
  date: string;
  seed: string;
  listedFor: RhymeKey[];
}

/**
 * A listed Seed Word would make the other family's words accepted guesses on its day, since a Rhyme
 * holds both ways (ADR-0012, amended 2026-10-14). Reported, not repaired: which side gives way is the
 * editor's ruling.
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
