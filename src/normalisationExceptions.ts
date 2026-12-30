/**
 * Normalisation Exceptions (ADR-0011 amended 2026-11-14). The supplement cannot
 * take off an appended variant, since what it writes goes back through every rule.
 * Only an appended reading can be excepted, so a word is never left with no
 * reading.
 * File: `data/normalisation-exceptions.txt`, `<word> <ARPAbet reading>` a line.
 */

import { markReadings, withoutAppended, type AppendedFrom } from "./appendedReadings.ts";
import { normaliseWord } from "./cmudict.ts";
import { mergeWeakVowels } from "./normalise.ts";
import { isPhoneme, type Pronunciation } from "./phonology.ts";

export interface NormalisationException {
  word: string;
  reading: Pronunciation;
}

export type RefusalReason = "only-reading" | "not-appended";

export interface AppliedNormalisationExceptions {
  applied: NormalisationException[];
  refused: (NormalisationException & { reason: RefusalReason })[];
  /** The word no longer holds the reading. */
  stale: NormalisationException[];
  malformed: string[];
}

export interface NormalisationExceptionTarget {
  pronunciations: Map<string, Pronunciation[]>;
  appendedFrom: AppendedFrom;
  unmergedReadings?: Map<string, Pronunciation[]>;
}

export function serialiseNormalisationException(exception: NormalisationException): string {
  return `${normaliseWord(exception.word)} ${exception.reading.join(" ")}\n`;
}

/** A line that does not read goes to `malformed` and is skipped: a throw would stop a build nobody is attending. */
export function parseNormalisationExceptions(text: string): { entries: NormalisationException[]; malformed: string[] } {
  const entries: NormalisationException[] = [];
  const malformed: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0]!.trim();
    if (line === "") continue;
    const [word, ...reading] = line.split(/\s+/);
    if (reading.length === 0 || !reading.every(isPhoneme)) malformed.push(line);
    else entries.push({ word: normaliseWord(word!), reading });
  }
  return { entries, malformed };
}

const spelt = (reading: Pronunciation): string => reading.join(" ");

/**
 * Each line is read against the readings as Normalisation left them, so an appended
 * reading's own variant can be excepted with it. The Weak Rhyme's unmerged reading
 * goes too, found by either of two tests: the same place when both lists are one
 * length, or, where the weak-vowel merge made two readings one (`article`), the
 * longer unmerged list's variants of each (ADR-0011, appendix).
 */
export function applyNormalisationExceptions(text: string, target: NormalisationExceptionTarget): AppliedNormalisationExceptions {
  const { entries, malformed } = parseNormalisationExceptions(text);
  const out: AppliedNormalisationExceptions = { applied: [], refused: [], stale: [], malformed };
  const going = new Map<string, Set<number>>();

  for (const entry of entries) {
    const readings = markReadings(target.pronunciations.get(entry.word) ?? [], target.appendedFrom.get(entry.word));
    const at = readings.findIndex((r) => spelt(r.pronunciation) === spelt(entry.reading));
    if (at === -1 || going.get(entry.word)?.has(at)) out.stale.push(entry);
    else if (readings.length === 1) out.refused.push({ ...entry, reason: "only-reading" });
    else if (readings[at]!.madeFrom === null) out.refused.push({ ...entry, reason: "not-appended" });
    else {
      going.set(entry.word, (going.get(entry.word) ?? new Set()).add(at));
      out.applied.push(entry);
    }
  }

  for (const [word, places] of going) {
    const readings = target.pronunciations.get(word)!;
    const unmerged = target.unmergedReadings?.get(word);
    const left = withoutAppended(readings, target.appendedFrom.get(word)!, places);
    target.pronunciations.set(word, left.readings);
    if (left.madeFrom.length > 0) target.appendedFrom.set(word, left.madeFrom);
    else target.appendedFrom.delete(word);
    if (unmerged) {
      const aligned = unmerged.length === readings.length;
      const excepted = new Set([...places].map((i) => spelt(readings[i]!)));
      target.unmergedReadings!.set(word, unmerged.filter((u, i) => !(aligned && places.has(i)) && !excepted.has(spelt(mergeWeakVowels(u)))));
    }
  }
  return out;
}
