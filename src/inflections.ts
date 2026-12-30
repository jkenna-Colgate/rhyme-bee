/**
 * A word's inflectional relatives, for a supplement ruling (ADR-0009). The forms
 * built on it are a cheap net by spelling, which the caller filters by the
 * dictionary. The bases under it come from `Derivation`, so the evidence and the
 * engine's verdict come from one rule.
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

  if (w.endsWith("e")) {
    add(w + "s");
    add(w + "d");
    add(w.slice(0, -1) + "ing"); // rate -> rating
  } else if (w.endsWith("y") && w.length > 2 && !VOWEL.test(w[w.length - 2]!)) {
    add(w.slice(0, -1) + "ies"); // carry -> carries
    add(w.slice(0, -1) + "ied"); // carry -> carried
    add(w + "ing");
  } else {
    add(w + "s");
    add(w + "es");
    add(w + "ed");
    add(w + "ing");
    const last = w[w.length - 1]!;
    if (DOUBLES.test(last)) {
      add(w + last + "ed"); // stop -> stopped
      add(w + last + "ing");
    }
  }

  for (const base of derivation.lemmaCandidates(w)) if (base !== w) add(base);

  return [...new Set(out)].filter((v) => v !== w);
}
