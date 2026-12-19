/**
 * Coverage derivation: gives a known word with no reading one composed from a
 * known stem's reading and an affix's configured phonemes, so nothing is inferred
 * from spelling (ADR-0009 amended). It runs after the supplement and before
 * Normalisation, and supplies readings only: never wordhood, and never over an
 * existing reading. A target must be in the prevalence norms, which keeps it to
 * attested vocabulary and gives every derived word a knownness to tier on.
 *
 * One pass: readings are staged and written once every target is considered, so
 * `misunderstand` waits a build for `understand`. Chaining would stack one
 * segmentation on another, and the report would stop naming a checkable stem.
 */

import { AFFIX_RULES } from "./affixes.ts";
import type { Pronunciation } from "./phonology.ts";

/** `words` and `names` are read-only by type: derivation supplies readings and never wordhood. */
export interface CoverageTarget {
  /** Surface form -> its pronunciations (mutated in place). */
  pronunciations: Map<string, Pronunciation[]>;
  /** The wordhood gate — read only; derivation never adds to it. */
  words: ReadonlySet<string>;
  /** Proper nouns — read only; a name is never given a reading. */
  names: ReadonlySet<string>;
  /** Lemma -> knownness. Bounds the candidate set to attested vocabulary. */
  prevalence: ReadonlyMap<string, number>;
}

/** One line of the derived-words report. */
export interface DerivedWord {
  /** The word that gained a reading. */
  word: string;
  /** The known word whose reading it was composed from. */
  stem: string;
  /** The affix rule that produced it, e.g. `prefix:un`. */
  rule: string;
}

/** The words this stage may give a reading to, in a stable order; also answers which words are still unreachable. */
export function* derivationTargets(target: CoverageTarget): Generator<string> {
  for (const word of target.prevalence.keys()) {
    if (!target.words.has(word)) continue;
    if (target.names.has(word)) continue;
    if ((target.pronunciations.get(word)?.length ?? 0) > 0) continue;
    yield word;
  }
}

/** Collapse readings that compose to the same thing, preserving order. */
function dedupe(readings: Pronunciation[]): Pronunciation[] {
  const seen = new Set<string>();
  return readings.filter((reading) => {
    const key = reading.join(" ");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The first rule that reaches `word`, with every reading of its stem, since a
 * Submission rhymes on any reading (ADR-0001), unless the rule's `admits` refuses
 * the stem. The stem must carry wordhood, or a surname could father a family of
 * readings no player meant.
 */
function derive(
  word: string,
  target: CoverageTarget,
): { stem: string; rule: string; readings: Pronunciation[] } | null {
  for (const rule of AFFIX_RULES) {
    for (const stem of rule.stemsOf(word)) {
      if (!target.words.has(stem) || target.names.has(stem)) continue;
      const stemReadings = target.pronunciations.get(stem);
      if (!stemReadings || stemReadings.length === 0) continue;
      if (!rule.admits(stemReadings)) continue;

      const readings = dedupe(
        stemReadings
          .map((reading) => rule.read(reading))
          .filter((reading): reading is Pronunciation => reading !== null),
      );
      if (readings.length > 0) return { stem, rule: rule.name, readings };
    }
  }
  return null;
}

/** Runs the stage in place and returns the derived-words report, sorted by word, so over-generation is visible. */
export function applyCoverage(target: CoverageTarget): DerivedWord[] {
  const staged = new Map<string, Pronunciation[]>();
  const report: DerivedWord[] = [];

  for (const word of derivationTargets(target)) {
    const found = derive(word, target);
    if (found === null) continue;
    staged.set(word, found.readings);
    report.push({ word, stem: found.stem, rule: found.rule });
  }

  // Written only now, so nothing derived above could have been read as a stem.
  for (const [word, readings] of staged) target.pronunciations.set(word, readings);

  report.sort((a, b) => a.word.localeCompare(b.word));
  return report;
}
