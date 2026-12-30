/** A built index to a plain JSON artifact and back; Maps and Sets are stored as arrays and rehydrated here. */

import type { AppendedFrom } from "./appendedReadings.ts";
import type { Pronunciation, RhymeKey } from "./phonology.ts";
import {
  RhymeIndex,
  type RhymeIndexConfig,
  type RhymeIndexData,
} from "./rhymeIndex.ts";

/** Raise it when an artifact built before a change would load and be read wrongly. */
const FORMAT = 1;

export interface SerialisedIndex {
  /** Absent from an older artifact, which does not say which readings are appended, so a Seed Word could be pinned to one. */
  format: number;
  /** Pinned source versions, for reproducibility. */
  sources: Record<string, string>;
  /** A word, its readings and, only where Normalisation appended some, what each of those was made from (`AppendedFrom`). */
  pronunciations: [word: string, readings: Pronunciation[], madeFrom?: number[]][];
  /** Optional, so an older artifact still loads; it reads every word as written. */
  unmergedReadings?: [string, Pronunciation[]][];
  words: string[];
  names: string[];
  prevalence: [string, number][];
  /** Optional, so an older artifact still loads; it lists no Unconfirmed Rhyme. */
  unconfirmedRhymes?: [string, RhymeKey[]][];
  config: RhymeIndexConfig;
}

export function serialise(
  data: RhymeIndexData,
  config: RhymeIndexConfig,
  sources: Record<string, string>,
): SerialisedIndex {
  return {
    format: FORMAT,
    sources,
    pronunciations: [...data.pronunciations].map(([word, readings]) => {
      const madeFrom = data.appendedFrom.get(word);
      return madeFrom ? [word, readings, madeFrom] : [word, readings];
    }),
    unmergedReadings: [...(data.unmergedReadings ?? new Map()).entries()],
    words: [...data.words],
    names: [...data.names],
    prevalence: [...data.prevalence.entries()],
    unconfirmedRhymes: [...(data.unconfirmedRhymes ?? new Map()).entries()],
    config,
  };
}

export function deserialise(artifact: SerialisedIndex): RhymeIndex {
  if (artifact.format !== FORMAT) {
    throw new Error(
      `This Rhyme Index is in format ${artifact.format ?? "0"}, and this code reads format ${FORMAT}. ` +
        "Rebuild it with `npm run build:index`.",
    );
  }
  const pronunciations = new Map<string, Pronunciation[]>();
  const appendedFrom: AppendedFrom = new Map();
  for (const [word, readings, madeFrom] of artifact.pronunciations) {
    pronunciations.set(word, readings);
    if (madeFrom) appendedFrom.set(word, madeFrom);
  }
  const data: RhymeIndexData = {
    pronunciations,
    appendedFrom,
    unmergedReadings: new Map(artifact.unmergedReadings ?? []),
    words: new Set(artifact.words),
    names: new Set(artifact.names),
    prevalence: new Map(artifact.prevalence),
    unconfirmedRhymes: new Map(artifact.unconfirmedRhymes ?? []),
  };
  return new RhymeIndex(data, artifact.config);
}
