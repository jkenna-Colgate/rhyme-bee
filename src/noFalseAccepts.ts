/**
 * The No False Accepts half of a Batch. A scored Answer goes to the Judge when
 * Wiktionary's General American readings all miss the Seed Word's Rhyme Key (one
 * agreeing reading is enough, as for a Rhyme), when the names data holds it (no
 * doubt by itself, since most such Answers are ordinary words), or when only an
 * appended Normalisation reading puts it on the key, which Wiktionary's readings
 * cannot confirm because they pass through the same rules.
 *
 * Nothing the hunt finds lands on the Judge's word: a correction here would be an
 * Overrule, and once the maintainer has left nothing undoes a wrong Demotion. So
 * high-confidence doubts go on the ruling list, and below that the Answer stays
 * scored. The day passes when every listed Answer is ruled and none corrected or
 * demoted still scores after the rebuild. Leaving or keeping is a ruling; a skip
 * is not, and fails the day, since the Answer stays scored on nobody's word.
 */

import { reachesKeyOnlyByAppended, type MarkedReading } from "./appendedReadings.ts";
import { readingsReachKey, type RhymeRuling, type WordhoodRuling } from "./judge.ts";
import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";
import { schwaTwinOf } from "./schwaTwins.ts";
import type { Decision } from "./rulingList.ts";

// ---- the hunt ------------------------------------------------------------------

/** Why the hunt sent an Answer to the Judge. */
export type HuntReason = "another-key" | "names-hit" | "appended-only";

export interface HuntedAnswer {
  word: string;
  reasons: HuntReason[];
  /** The Rhyme Keys of its Wiktionary readings. Empty when Wiktionary has none. */
  wiktionaryKeys: RhymeKey[];
}

/** What the hunt reads about an Answer. */
export interface AnswerFacts {
  /** Its Wiktionary readings, normalised as the build normalises CMUdict's. */
  wiktionaryReadings: (word: string) => readonly Pronunciation[];
  /** Whether the names data holds it. */
  isName: (word: string) => boolean;
  /** The game's readings, each marked if Normalisation appended it (`RhymeIndex.readingsOf`). */
  readingsOf: (word: string) => readonly MarkedReading[];
}

/** The scored Answers of one Seed Word the hunt puts to the Judge, in alphabetical order. */
export function huntAnswers(answers: readonly string[], seedKey: RhymeKey, facts: AnswerFacts): HuntedAnswer[] {
  const twin = schwaTwinOf(seedKey);
  const seedKeys = twin === null ? [seedKey] : [seedKey, twin];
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

// ---- the ruling list -----------------------------------------------------------

/** One hunted Answer with what the Judge said of it. */
export interface HuntRuling {
  seedWord: string;
  rhymeKey: RhymeKey;
  answer: HuntedAnswer;
  rhyme: RhymeRuling;
  /** Absent when the wordhood question was not answered. */
  wordhood?: WordhoodRuling;
}

/** What a high-confidence ruling doubts about a scored Answer. */
export type Doubt = "no-rhyme" | "name" | "not-a-word";

/** A ruling as it is listed, with what it doubts. A member of a day's group the Judge did not hold doubts nothing. */
export interface ListedAnswer extends HuntRuling {
  doubts: Doubt[];
}

/** What a ruling holds the Answer for: each high-confidence doubt it has, if any. */
function doubtsOf(r: HuntRuling): Doubt[] {
  const doubts: Doubt[] = [];
  if (r.rhyme.verdict === "no-rhyme" && r.rhyme.confidence === "high") doubts.push("no-rhyme");
  if (r.wordhood?.confidence === "high" && (r.wordhood.verdict === "name" || r.wordhood.verdict === "not-a-word")) doubts.push(r.wordhood.verdict);
  return doubts;
}

/** The rulings that go on the maintainer's list: those with a high-confidence doubt, in the order given. */
export function rulingList(rulings: readonly HuntRuling[]): ListedAnswer[] {
  return rulings.flatMap((r) => {
    const doubts = doubtsOf(r);
    return doubts.length ? [{ ...r, doubts }] : [];
  });
}

/**
 * A day's appended-only Answers, listed together once the Judge holds any one: it
 * is an alarm for the day, not a verdict per word. On `event` it held `vestment`
 * and passed `comment`, the same shape, and ruling those apart would itself be a
 * Trust failure. Only a held member carries doubts.
 */
export interface AppendedGroup {
  seedWord: string;
  rhymeKey: RhymeKey;
  members: ListedAnswer[];
}

/** The groups, then every other high-confidence doubt, in order; a word in a group is listed only there. */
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

// ---- the gate ------------------------------------------------------------------

export interface NoFalseAcceptsResult {
  result: "pass" | "fail";
  /** Listed Answers with no ruling, in alphabetical order. */
  unruled: string[];
  /** Answers corrected or demoted that the rebuilt index still scores. */
  stillScored: string[];
}

/** The gate on one Seed Word after ruling; `isScored` reads the rebuilt index. */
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
