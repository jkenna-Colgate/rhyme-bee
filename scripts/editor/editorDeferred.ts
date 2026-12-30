/**
 * The Candidate Queue's second section: the readings the add path asked an agent
 * for and did not get, read back from `data/deferred-readings.jsonl`. Opens no
 * file; the records and the evidence context arrive as arguments.
 *
 * `agent-unavailable` wants a retry, which is the add path run again at the
 * recorded Rhyme Key. `agent-reading-failed-verification` offers the refused
 * reading on the correction approve card, so the player is told the word does
 * not rhyme rather than that it is unknown.
 *
 * The file is append-only, since it is what makes the composition's miss rate
 * countable (ADR-0014). A deferral whose word the engine now reads is derived as
 * `answered`, as a Candidate is derived `resolved`.
 */

import { normaliseWord } from "../../src/cmudict.ts";
import { isRhymeKeyShape } from "../../src/declines.ts";
import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import {
  gatherEvidence,
  type EvidenceContext,
  type ReadingEvidence,
} from "../../src/supplementEvidence.ts";
import { parseReading } from "./editorReading.ts";

/** Why the add path could not write a reading. The add path's own two cases. */
export type DeferredReason = "agent-unavailable" | "agent-reading-failed-verification";

/**
 * One word the add path could not resolve, before the append stamps it.
 * `proposed` is the refused reading, on the record because the editor cannot
 * judge a reading they cannot see; null for `agent-unavailable`.
 */
export interface DeferredReading {
  word: string;
  /** The Rhyme Key the add was aimed at, which is what a retry re-aims at. */
  rhymeKey: RhymeKey;
  reason: DeferredReason;
  proposed: Pronunciation | null;
}

/** One line of `data/deferred-readings.jsonl`: a deferral and when it happened. */
export interface DeferredRecord extends DeferredReading {
  /** ISO 8601, stamped by the append. */
  timestamp: string;
}

/** What every deferral carries, whatever state it is in. */
export interface DeferralIdentity {
  /** Normalised, as the add path recorded it. */
  word: string;
  /** The Rhyme Key it was aimed at. A retry is aimed at this one, never a day's. */
  rhymeKey: RhymeKey;
  /** The record on file, unaltered. */
  record: DeferredRecord;
}

/**
 * - **answered**: the engine reads the word now; the retry landed or the reading was approved.
 * - **unreached**: no reading and none proposed. The act is a retry.
 * - **proposed**: a reading missed the target. The act is the approve card only:
 *   asking the agent again would give a different reading from the one being judged.
 */
export type ReadDeferral =
  | (DeferralIdentity & { state: "answered"; readings: ReadingEvidence[] })
  | (DeferralIdentity & { state: "unreached" })
  | (DeferralIdentity & { state: "proposed"; proposed: Pronunciation });

/** The closed set of states, as names. */
export type DeferralState = ReadDeferral["state"];

/** True when a deferral still wants the editor. Only `answered` does not. */
export function isDeferralOutstanding(deferral: ReadDeferral): boolean {
  return deferral.state !== "answered";
}

/** The whole second section, read. */
export interface DeferredSection {
  /** One entry per word and Rhyme Key, oldest deferral first. */
  entries: readonly ReadDeferral[];
  /** How many still want the editor. */
  outstanding: number;
}

/**
 * Frozen because it is one object shared by every caller: pushing onto it would
 * edit everyone's empty section for the life of the process.
 */
export const NO_DEFERRALS: DeferredSection = Object.freeze({
  entries: Object.freeze([]),
  outstanding: 0,
});

/**
 * One entry per normalised word and Rhyme Key, and the last line wins: a word
 * retried and deferred again is two lines. Later in the file is later in time,
 * so it is read off the order, not the timestamp. Normalising the word stops two
 * lines differing in case from showing one word twice under one React key.
 *
 * The pair is shaped like `declineKey` without calling it: a deferral is not a
 * ruling, and the two must stay free to vary apart.
 */
export function readDeferredSection(
  records: readonly DeferredRecord[],
  ctx: EvidenceContext,
): DeferredSection {
  const latest = new Map<string, DeferredRecord>();
  for (const record of records) {
    // A `Map` keeps the first put's position and the last put's value: the order and the winner in one pass.
    latest.set(deferralKey(record), record);
  }

  const entries = [...latest.values()].map((record) => readDeferral(record, ctx));
  return { entries, outstanding: entries.filter(isDeferralOutstanding).length };
}

/** `normaliseWord`, as `gatherEvidence` does, so the identity agrees with the word displayed. */
function deferralKey(record: DeferredRecord): string {
  return `${normaliseWord(record.word)}\t${record.rhymeKey}`;
}

/**
 * Answered first: the add path defers only words with no reading, so "the
 * engine reads it now" means something has answered since, whatever the file
 * remembers. Then the proposal. A failed-verification line with no reading on it
 * predates the field and falls through to the retry rather than an empty card.
 */
function readDeferral(record: DeferredRecord, ctx: EvidenceContext): ReadDeferral {
  const evidence = gatherEvidence(record.word, record.rhymeKey, ctx);
  const identity: DeferralIdentity = { word: evidence.word, rhymeKey: record.rhymeKey, record };

  if (evidence.direct.length > 0) {
    return { ...identity, state: "answered", readings: evidence.direct };
  }

  if (record.reason === "agent-reading-failed-verification" && record.proposed !== null) {
    return { ...identity, state: "proposed", proposed: record.proposed };
  }

  return { ...identity, state: "unreached" };
}

/** One record as a newline-terminated line, ready to append. */
export function serialiseDeferredReading({ word, rhymeKey, reason, proposed, timestamp }: DeferredRecord): string {
  return `${JSON.stringify({ word, rhymeKey, reason, proposed, timestamp })}\n`;
}

/**
 * One JSON object per line; a line that will not read is dropped, not thrown,
 * like `parseCandidates` and `parseDeclines`, so one bad line cannot blank a
 * work list. The demotion list is the deliberate opposite, because losing a
 * demotion silently would change a verdict. A missing `proposed` reads as none.
 */
export function parseDeferredReadings(text: string): DeferredRecord[] {
  const out: DeferredRecord[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    const record = toRecord(parsed);
    if (record !== null) out.push(record);
  }
  return out;
}

const REASONS: ReadonlySet<string> = new Set<DeferredReason>([
  "agent-unavailable",
  "agent-reading-failed-verification",
]);

/** Builds the record rather than testing it, so an older line without `proposed` still reads. */
function toRecord(value: unknown): DeferredRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const { word, rhymeKey, reason, timestamp } = record;
  if (typeof word !== "string" || word === "") return null;
  if (typeof rhymeKey !== "string" || !isRhymeKeyShape(rhymeKey)) return null;
  if (typeof reason !== "string" || !REASONS.has(reason)) return null;
  if (typeof timestamp !== "string" || timestamp === "") return null;

  const proposed = toPronunciation(record["proposed"]);
  return { word, rhymeKey, reason: reason as DeferredReason, proposed, timestamp };
}

/**
 * Judged by `parseReading`'s shape, so the section never shows a reading the
 * correction route would refuse. Elements are checked to be strings before the
 * join, and the parse must come back unchanged: a line it had to tidy is not one
 * the add path wrote.
 */
function toPronunciation(value: unknown): Pronunciation | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (!value.every((p) => typeof p === "string")) return null;
  const parsed = parseReading(value.join(" "));
  if (parsed === null || parsed.length !== value.length) return null;
  return parsed.every((phoneme, i) => phoneme === value[i]) ? parsed : null;
}
