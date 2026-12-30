/** The file is append-only, since it is what makes the composition's miss rate countable (ADR-0014). */

import { normaliseWord } from "../../src/cmudict.ts";
import { isRhymeKeyShape } from "../../src/declines.ts";
import type { Pronunciation, RhymeKey } from "../../src/phonology.ts";
import {
  gatherEvidence,
  type EvidenceContext,
  type ReadingEvidence,
} from "../../src/supplementEvidence.ts";
import { parseReading } from "./editorReading.ts";

export type DeferredReason = "agent-unavailable" | "agent-reading-failed-verification";

export interface DeferredReading {
  word: string;
  rhymeKey: RhymeKey;
  reason: DeferredReason;
  proposed: Pronunciation | null;
}

export interface DeferredRecord extends DeferredReading {
  timestamp: string;
}

export interface DeferralIdentity {
  word: string;
  /** A retry is aimed at this one, never a day's. */
  rhymeKey: RhymeKey;
  record: DeferredRecord;
}

/** `proposed` is approved or not, never retried: a retry would give a different reading from the one being judged. */
export type ReadDeferral =
  | (DeferralIdentity & { state: "answered"; readings: ReadingEvidence[] })
  | (DeferralIdentity & { state: "unreached" })
  | (DeferralIdentity & { state: "proposed"; proposed: Pronunciation });

export type DeferralState = ReadDeferral["state"];

export function isDeferralOutstanding(deferral: ReadDeferral): boolean {
  return deferral.state !== "answered";
}

export interface DeferredSection {
  entries: readonly ReadDeferral[];
  outstanding: number;
}

export const NO_DEFERRALS: DeferredSection = Object.freeze({
  entries: Object.freeze([]),
  outstanding: 0,
});

export function readDeferredSection(
  records: readonly DeferredRecord[],
  ctx: EvidenceContext,
): DeferredSection {
  const latest = new Map<string, DeferredRecord>();
  for (const record of records) {
    // The last line wins, and keeps the first one's place: a `Map` holds the first put's position and the last put's value.
    latest.set(deferralKey(record), record);
  }

  const entries = [...latest.values()].map((record) => readDeferral(record, ctx));
  return { entries, outstanding: entries.filter(isDeferralOutstanding).length };
}

function deferralKey(record: DeferredRecord): string {
  return `${normaliseWord(record.word)}\t${record.rhymeKey}`;
}

/**
 * The add path defers only words with no reading, so one that reads now has been answered since. A
 * failed-verification line with no reading on it predates the field, and gets the retry rather than an empty card.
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

export function serialiseDeferredReading({ word, rhymeKey, reason, proposed, timestamp }: DeferredRecord): string {
  return `${JSON.stringify({ word, rhymeKey, reason, proposed, timestamp })}\n`;
}

/**
 * A line that will not read is dropped, so one bad line cannot blank a work list. The demotion list throws instead,
 * because losing a demotion silently would change a verdict.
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

/** Unchanged by `parseReading` or refused, so the section never shows a reading the correction route would refuse. */
function toPronunciation(value: unknown): Pronunciation | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  if (!value.every((p) => typeof p === "string")) return null;
  const parsed = parseReading(value.join(" "));
  if (parsed === null || parsed.length !== value.length) return null;
  return parsed.every((phoneme, i) => phoneme === value[i]) ? parsed : null;
}
