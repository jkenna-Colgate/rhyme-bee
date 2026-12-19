/**
 * Plausible inflectional relatives of a word, for a supplement ruling (ADR-0009):
 * forms built on it (`overjoy` to `overjoyed`), a cheap orthographic net the
 * caller filters by the dictionary, and bases under it (`overjoyed` to
 * `overjoy`), which go through `Derivation` so the evidence and the engine's
 * verdict come from one rule. Never the word itself.
 */

import type { Derivation } from "./derivation.ts";

const VOWEL = /[aeiou]/;
const DOUBLES = /[bcdfghjklmnpqrstvwxz]/;

export function inflectionalVariants(word: string, derivation: Derivation): string[] {
  const w = word.trim().toLowerCase();
  const out: string[] = [];
  const add = (v: string) => {
    if (v.length > 1) out.push(v);
  };

  // Forms built on the word (it is the lemma; find its inflections).
  if (w.endsWith("e")) {
    add(w + "s"); // rate -> rates
    add(w + "d"); // rate -> rated
    add(w.slice(0, -1) + "ing"); // rate -> rating
  } else if (w.endsWith("y") && w.length > 2 && !VOWEL.test(w[w.length - 2]!)) {
    add(w.slice(0, -1) + "ies"); // carry -> carries
    add(w.slice(0, -1) + "ied"); // carry -> carried
    add(w + "ing"); // carry -> carrying
  } else {
    add(w + "s"); // overjoy -> overjoys
    add(w + "es"); // church -> churches
    add(w + "ed"); // overjoy -> overjoyed
    add(w + "ing"); // overjoy -> overjoying
    const last = w[w.length - 1]!;
    if (DOUBLES.test(last)) {
      add(w + last + "ed"); // stop -> stopped
      add(w + last + "ing"); // stop -> stopping
    }
  }

  // Base forms under the word (it is an inflection; find its lemma) — under the
  // sound gate, so a base the engine would refuse is never offered as evidence.
  for (const base of derivation.lemmaCandidates(w)) if (base !== w) add(base);

  return [...new Set(out)].filter((v) => v !== w);
}
