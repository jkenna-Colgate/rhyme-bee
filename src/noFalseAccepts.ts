/**
 * Nothing the hunt finds lands on the Judge's word: a correction here would be an Overrule, and once
 * the maintainer has left nothing undoes a wrong Demotion.
 */

import { reachesKeyOnlyByAppended, type MarkedReading } from "./appendedReadings.ts";
import { readingsReachKey, type RhymeRuling, type WordhoodRuling } from "./judge.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";
import { keysCountingAs } from "./schwaTwins.ts";
import type { Decision } from "./rulingList.ts";

/**
 * `names-hit` is no doubt by itself, since most such Answers are ordinary words. `appended-only` is
 * sent because Wiktionary cannot confirm it: its readings pass through the same Normalisation.
 */
export type HuntReason = "another-key" | "names-hit" | "appended-only";

export interface HuntedAnswer {
  word: string;
  reasons: HuntReason[];
  wiktionaryKeys: RhymeKey[];
}

export interface AnswerFacts {
  /** Normalised as the build normalises CMUdict's. */
  wiktionaryReadings: (word: string) => readonly Pronunciation[];
  isName: (word: string) => boolean;
  readingsOf: (word: string) => readonly MarkedReading[];
}

export function huntAnswers(answers: readonly string[], seedKey: RhymeKey, facts: AnswerFacts): HuntedAnswer[] {
  const seedKeys = keysCountingAs(seedKey);
  const out: HuntedAnswer[] = [];
  for (const word of [...new Set(answers)].sort()) {
    const readings = facts.wiktionaryReadings(word);
    const reasons: HuntReason[] = [];
    if (readings.length > 0 && !readingsReachKey(readings, seedKey)) reasons.push("another-key");
    if (facts.isName(word)) reasons.push("names-hit");
    if (reachesKeyOnlyByAppended(facts.readingsOf(word), seedKeys)) reasons.push("appended-only");
    if (reasons.length === 0) continue;
    const keys = [...new Set(readings.map(rhymeKeyOf).filter((k): k is RhymeKey => k !== null))];
    out.push({ word, reasons, wiktionaryKeys: keys });
  }
  return out;
}

export interface HuntRuling {
  seedWord: string;
  rhymeKey: RhymeKey;
  answer: HuntedAnswer;
  rhyme: RhymeRuling;
  /** Absent when the wordhood question was not answered. */
  wordhood?: WordhoodRuling;
}

export type Doubt = "no-rhyme" | "name" | "not-a-word";

export interface ListedAnswer extends HuntRuling {
  /** Empty for a member of a day's group the Judge did not hold. */
  doubts: Doubt[];
}

function doubtsOf(r: HuntRuling): Doubt[] {
  const doubts: Doubt[] = [];
  if (r.rhyme.verdict === "no-rhyme" && r.rhyme.confidence === "high") doubts.push("no-rhyme");
  if (r.wordhood?.confidence === "high" && (r.wordhood.verdict === "name" || r.wordhood.verdict === "not-a-word")) doubts.push(r.wordhood.verdict);
  return doubts;
}

export function rulingList(rulings: readonly HuntRuling[]): ListedAnswer[] {
  return rulings.flatMap((r) => {
    const doubts = doubtsOf(r);
    return doubts.length ? [{ ...r, doubts }] : [];
  });
}

/**
 * Listed together once the Judge holds any one: it is an alarm for the day, not a verdict per word.
 * On `event` it held `vestment` and passed `comment`, the same shape, and ruling those apart would
 * itself be a Trust failure.
 */
export interface AppendedGroup {
  seedWord: string;
  rhymeKey: RhymeKey;
  members: ListedAnswer[];
}

export function huntListing(rulings: readonly HuntRuling[]): { answers: ListedAnswer[]; groups: AppendedGroup[] } {
  const appendedOnly = (r: HuntRuling) => r.answer.reasons.includes("appended-only");
  const heldDays = new Set(rulings.filter((r) => appendedOnly(r) && doubtsOf(r).length).map((r) => r.seedWord));
  const grouped = (r: HuntRuling) => heldDays.has(r.seedWord) && appendedOnly(r);
  const groups: AppendedGroup[] = [];
  for (const r of rulings.filter(grouped)) {
    let group = groups.find((g) => g.seedWord === r.seedWord);
    if (!group) groups.push((group = { seedWord: r.seedWord, rhymeKey: r.rhymeKey, members: [] }));
    group.members.push({ ...r, doubts: doubtsOf(r) });
  }
  return { answers: rulingList(rulings.filter((r) => !grouped(r))), groups };
}

export interface NoFalseAcceptsResult {
  result: "pass" | "fail";
  unruled: string[];
  /** Answers corrected or demoted that the rebuilt index still scores. */
  stillScored: string[];
}

/** A skip fails the day, since the Answer then stays scored on nobody's word. */
export function noFalseAcceptsResult(
  listed: readonly string[],
  decisions: ReadonlyMap<string, Decision>,
  isScored: (word: string) => boolean,
): NoFalseAcceptsResult {
  const unruled: string[] = [];
  const stillScored: string[] = [];
  for (const word of [...new Set(listed)].sort()) {
    const d = decisions.get(word);
    if (!d || d.kind === "unruled") unruled.push(word);
    else if ((d.kind === "correction" || d.kind === "demotion") && isScored(word)) stillScored.push(word);
  }
  return { result: unruled.length || stillScored.length ? "fail" : "pass", unruled, stillScored };
}
