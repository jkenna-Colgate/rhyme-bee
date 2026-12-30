/** The readings Normalisation appended, and what it made each of them from. */

import { rhymeKeyOf, type Pronunciation, type RhymeKey } from "./phonology.ts";

/**
 * A word -> the place, among its readings, of what each reading Normalisation
 * appended was made from. The appended readings are a word's last ones, in order,
 * so a word with three readings and one entry here had its third appended. A word
 * with none appended is absent.
 */
export type AppendedFrom = Map<string, number[]>;

/** One reading as the index holds it. */
export interface MarkedReading {
  pronunciation: Pronunciation;
  /** The reading Normalisation made this one from, or null for a reading the word was given. */
  madeFrom: Pronunciation | null;
}

export function markReadings(readings: readonly Pronunciation[], madeFrom: readonly number[] = []): MarkedReading[] {
  const given = readings.length - madeFrom.length;
  return readings.map((pronunciation, i) => ({
    pronunciation,
    madeFrom: i < given ? null : readings[madeFrom[i - given]!]!,
  }));
}

/**
 * A word's readings without the appended ones at the places in `gone`. A reading
 * made from one of those is then held as made from what that one was made from.
 */
export function withoutAppended(
  readings: readonly Pronunciation[],
  madeFrom: readonly number[],
  gone: ReadonlySet<number>,
): { readings: Pronunciation[]; madeFrom: number[] } {
  const given = readings.length - madeFrom.length;
  const sourceOf = (place: number): number => {
    const source = madeFrom[place - given]!;
    return gone.has(source) ? sourceOf(source) : source;
  };
  const left = [...readings.keys()].filter((place) => !gone.has(place));
  return {
    readings: left.map((place) => readings[place]!),
    madeFrom: left.filter((place) => place >= given).map((place) => left.indexOf(sourceOf(place))),
  };
}

/**
 * True when some reading reaches one of `keys`, the Seed Word's and those merged
 * into its family, and every such reading was appended (ADR-0021, amended
 * 2026-11-02). Wiktionary's readings pass through the same rules, so a false accept
 * a rule makes is confirmed by that rule (`annual` was never sent for `cool`); only
 * where the reading came from catches it.
 */
export function reachesKeyOnlyByAppended(readings: readonly MarkedReading[], keys: readonly RhymeKey[]): boolean {
  const on = readings.filter((r) => {
    const key = rhymeKeyOf(r.pronunciation);
    return key !== null && keys.includes(key);
  });
  return on.length > 0 && on.every((r) => r.madeFrom !== null);
}
