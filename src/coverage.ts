import { AFFIX_RULES } from "./affixes.ts";
import type { Pronunciation } from "./phonology.ts";

export interface CoverageTarget {
  pronunciations: Map<string, Pronunciation[]>;
  words: ReadonlySet<string>;
  names: ReadonlySet<string>;
  /** Knownness by lemma. Bounds the targets to attested vocabulary. */
  prevalence: ReadonlyMap<string, number>;
}

export interface DerivedWord {
  word: string;
  stem: string;
  /** Such as `prefix:un`. */
  rule: string;
}

export function* derivationTargets(target: CoverageTarget): Generator<string> {
  for (const word of target.prevalence.keys()) {
    if (!target.words.has(word)) continue;
    if (target.names.has(word)) continue;
    if ((target.pronunciations.get(word)?.length ?? 0) > 0) continue;
    yield word;
  }
}

function dedupe(readings: Pronunciation[]): Pronunciation[] {
  const seen = new Set<string>();
  return readings.filter((reading) => {
    const key = reading.join(" ");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The stem must carry wordhood, or a surname could father a family of readings no player meant. */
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

export function applyCoverage(target: CoverageTarget): DerivedWord[] {
  const staged = new Map<string, Pronunciation[]>();
  const report: DerivedWord[] = [];

  for (const word of derivationTargets(target)) {
    const found = derive(word, target);
    if (found === null) continue;
    staged.set(word, found.readings);
    report.push({ word, stem: found.stem, rule: found.rule });
  }

  // Written only now: a derived reading used as a stem would stack one segmentation on another, and
  // the report would stop naming a checkable stem.
  for (const [word, readings] of staged) target.pronunciations.set(word, readings);

  report.sort((a, b) => a.word.localeCompare(b.word));
  return report;
}
