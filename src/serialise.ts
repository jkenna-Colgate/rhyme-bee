/** A built index to a plain JSON artifact and back; Maps and Sets are stored as arrays and rehydrated here. */

import type { Pronunciation, RhymeKey } from "./phonology.ts";
import {
  RhymeIndex,
  type RhymeIndexConfig,
  type RhymeIndexData,
} from "./rhymeIndex.ts";

export interface SerialisedIndex {
  /** Pinned source versions, for reproducibility. */
  sources: Record<string, string>;
  pronunciations: [string, Pronunciation[]][];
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
    sources,
    pronunciations: [...data.pronunciations.entries()],
    unmergedReadings: [...(data.unmergedReadings ?? new Map()).entries()],
    words: [...data.words],
    names: [...data.names],
    prevalence: [...data.prevalence.entries()],
    unconfirmedRhymes: [...(data.unconfirmedRhymes ?? new Map()).entries()],
    config,
  };
}

export function deserialise(artifact: SerialisedIndex): RhymeIndex {
  const data: RhymeIndexData = {
    pronunciations: new Map(artifact.pronunciations),
    unmergedReadings: new Map(artifact.unmergedReadings ?? []),
    words: new Set(artifact.words),
    names: new Set(artifact.names),
    prevalence: new Map(artifact.prevalence),
    unconfirmedRhymes: new Map(artifact.unconfirmedRhymes ?? []),
  };
  return new RhymeIndex(data, artifact.config);
}
