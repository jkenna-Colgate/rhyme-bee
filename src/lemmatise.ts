/**
 * Reduce a surface form to its lemma, for the knownness lookup only: the
 * prevalence data lists `gate`, not `gates` (ADR-0003). Never before rhyme
 * matching, where `gate` and `gates` have different Rhyme Keys. A three-letter
 * `-s` form gets no base here; `Derivation.lemmaCandidates` adds one where readings
 * show it sounds like one, so go through that whenever readings are available.
 */

import { STEM_EXCEPTIONS } from "./stemExceptions.ts";

/**
 * The word's own row when it has one, else the best-known candidate stem with a
 * row: the first stem would read `plates` as `plat`. Stems this gets wrong are
 * pinned in `stemExceptions.ts`. Every walk that tiers a word goes through here,
 * so none disagrees on which stem wins.
 */
export function knownStem(
  candidates: readonly string[],
  valueOf: (candidate: string) => number | undefined,
): { stem: string; value: number } | null {
  const [word, ...stems] = candidates;
  if (word === undefined) return null;
  const own = valueOf(word);
  if (own !== undefined) return { stem: word, value: own };
  let best: { stem: string; value: number } | null = null;
  for (const stem of stems) {
    const value = valueOf(stem);
    // Strictly greater, so a tie goes to the more specific stem, listed first.
    if (value !== undefined && (best === null || value > best.value)) best = { stem, value };
  }
  return best;
}

function dedupe(candidates: string[]): string[] {
  return [...new Set(candidates.filter((c) => c.length > 0))];
}

export function lemmaCandidates(word: string): string[] {
  const w = word.trim().toLowerCase();
  // A stem exception names the one stem the word reads as, and no rule runs.
  const excepted = STEM_EXCEPTIONS.get(w);
  if (excepted !== undefined) return [w, excepted];
  const candidates = [w];

  // plural / third-person: -ies -> -y, -es, -s
  if (w.endsWith("ies") && w.length > 4) candidates.push(w.slice(0, -3) + "y");
  if (w.endsWith("es") && w.length > 3) candidates.push(w.slice(0, -2));
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) candidates.push(w.slice(0, -1));

  // past / progressive: -ied -> -y, -ed, -ing, with de-doubling and +e restore
  if (w.endsWith("ied") && w.length > 4) candidates.push(w.slice(0, -3) + "y");
  if (w.endsWith("ed") && w.length > 3) {
    candidates.push(w.slice(0, -2)); // walked -> walk
    candidates.push(w.slice(0, -1)); // waded -> wade
  }
  // -ying -> -ie first, the more specific rule: dying is `die`, not `dye`.
  if (w.endsWith("ying") && w.length > 4) candidates.push(w.slice(0, -4) + "ie");
  if (w.endsWith("ing") && w.length > 4) {
    candidates.push(w.slice(0, -3)); // walking -> walk
    candidates.push(w.slice(0, -3) + "e"); // rating -> rate
  }

  // de-double a final consonant (stopped -> stop, running -> run)
  for (const base of [...candidates]) {
    if (/([bcdfghjklmnpqrstvwxz])\1$/.test(base)) {
      candidates.push(base.slice(0, -1));
    }
  }

  return dedupe(candidates);
}
