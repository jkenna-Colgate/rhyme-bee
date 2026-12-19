/**
 * CMUdict ingestion (BSD-2-Clause). Accepts both the two-space `cmudict-0.7b`
 * release and the single-space `cmudict.dict`; alternates are `WORD(1)`, and
 * comment lines start with `;;;`.
 */

import type { Pronunciation } from "./phonology.ts";

const VARIANT_SUFFIX = /\(\d+\)$/;

/** Normalise a surface form for lookup: lower-cased, whitespace-trimmed. */
export function normaliseWord(word: string): string {
  return word.trim().toLowerCase();
}

/** Surface forms lower-cased, with a word's alternate entries merged into one set. */
export function parseCmudict(text: string): Map<string, Pronunciation[]> {
  const dict = new Map<string, Pronunciation[]>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith(";;;")) continue;

    const tokens = line.split(/\s+/).filter((t) => t !== "");
    if (tokens.length < 2) continue;

    const head = tokens[0]!.replace(VARIANT_SUFFIX, "");
    const phonemes = tokens.slice(1);
    if (phonemes.length === 0) continue;

    const word = normaliseWord(head);
    const existing = dict.get(word);
    if (existing) existing.push(phonemes);
    else dict.set(word, [phonemes]);
  }
  return dict;
}
