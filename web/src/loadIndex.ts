/** The browser's index loader: `fetch`, `JSON.parse`, then the tested `deserialise`. */

import { deserialise, type SerialisedIndex } from "../../src/serialise.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";

export async function loadRhymeIndex(url: string): Promise<RhymeIndex> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Could not fetch the index (${response.status} ${response.statusText}).`);
  }
  const artifact = JSON.parse(await response.text()) as SerialisedIndex;
  return deserialise(artifact);
}
