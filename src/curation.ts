import { reachesKeyOnlyByAppended } from "./appendedReadings.ts";
import { lastStressedIndex, stressOf, type RhymeKey } from "./phonology.ts";
import { matchingPronunciation, splitFamily, type RhymeIndex } from "./rhymeIndex.ts";
import type { PuzzleFacts } from "./schedule.ts";
import {
  DEFAULT_SCORING_CONFIG,
  isRare,
  scoreEntry,
  type Scorable,
  type ScoringConfig,
} from "./scoring.ts";

export interface CurationOptions {
  sizeBand: { min: number; max: number };
  accentUnstable?: ReadonlySet<RhymeKey>;
  /** Representative word to the reason it is blocked. */
  blocked?: ReadonlyMap<string, string>;
  /** Difficulty is measured in Score, so retuning the rare bonus shifts the ranking (ADR-0007). */
  scoring?: ScoringConfig;
}

export interface FamilyEntry {
  rhymeKey: RhymeKey;
  representative: string;
  answerCount: number;
  bonusCount: number;
  multiplePronunciations: boolean;
  /** 0 to 1 (ADR-0007). */
  difficulty: number;
  /** Members not derived from a word in another Rhyme Key; zero makes a Shadow Key (ADR-0008). */
  nativeCount: number;
  /** Rhyme Keys folded into this one as its Schwa Twin (ADR-0010). */
  mergedKeys: RhymeKey[];
}

export type DropReason =
  | "below-band"
  | "above-band"
  | "accent-unstable"
  | "blocked"
  | "shadow-key"
  /** Every member is an Unconfirmed Rhyme somewhere, so none may be the Seed Word. */
  | "unconfirmed-rhyme"
  /** Every member is on the key only through a reading Normalisation appended, and none can be pinned to it. */
  | "appended-only";

export interface DroppedEntry {
  rhymeKey: RhymeKey;
  representative: string;
  reason: DropReason;
  note?: string;
}

export interface CurationReport {
  families: FamilyEntry[];
  /** Answer count to how many Rhyme Keys have it. */
  histogram: Map<number, number>;
  candidates: FamilyEntry[];
  dropped: DroppedEntry[];
}

export function chooseRepresentative(words: string[], index: RhymeIndex, rhymeKey: RhymeKey): string {
  return rankSeedWords(words, index, rhymeKey)[0]!;
}

/**
 * Main stress makes the rhyme heard the one the Puzzle is about (`cup`, not `makeup`). Native comes
 * before it because a family whose only main-stress words are inflections (`breathtaking`) is better
 * named by its native word. Length never leads: abbreviations that hold wordhood are always shorter
 * than their words. An Unconfirmed Rhyme ranks last and is not removed, because every family needs a
 * name in the report.
 */
export function rankSeedWords(words: string[], index: RhymeIndex, rhymeKey: RhymeKey): string[] {
  const ranks = new Map(
    words.map((word) => [
      word,
      {
        unconfirmed: index.isUnconfirmedRhyme(word) ? 1 : 0,
        derived: index.derivation.isDerived(word) ? 1 : 0,
        secondary: carriesMainStress(index, word, rhymeKey) ? 0 : 1,
        ambiguous: index.isAmbiguous(word) ? 1 : 0,
        knownness: index.tierOf(word).knownness ?? -Infinity,
      },
    ]),
  );
  return [...words].sort((a, b) => {
    const rankA = ranks.get(a)!;
    const rankB = ranks.get(b)!;
    return (
      rankA.unconfirmed - rankB.unconfirmed ||
      rankA.derived - rankB.derived ||
      rankA.secondary - rankB.secondary ||
      rankA.ambiguous - rankB.ambiguous ||
      rankB.knownness - rankA.knownness ||
      a.length - b.length ||
      a.localeCompare(b)
    );
  });
}

export function carriesMainStress(index: RhymeIndex, word: string, rhymeKey: RhymeKey): boolean {
  return index.readingsOf(word).some(({ pronunciation }) => {
    if (matchingPronunciation(rhymeKey, [pronunciation]) === null) return false;
    const opening = lastStressedIndex(pronunciation);
    return opening !== null && stressOf(pronunciation[opening]!) === 1;
  });
}

/** ADR-0004. The `play` script lets BAND_MIN and BAND_MAX override it. */
export const DEFAULT_PLAYABLE_BAND: { min: number; max: number } = { min: 20, max: 120 };

export function playableSeeds(
  index: RhymeIndex,
  band: { min: number; max: number } = DEFAULT_PLAYABLE_BAND,
): FamilyEntry[] {
  return curate(index, { sizeBand: band }).candidates;
}

/** The one Difficulty definition (ADR-0007). */
export function measureAnswers(
  answers: Scorable[],
  scoring: ScoringConfig = DEFAULT_SCORING_CONFIG,
): PuzzleFacts {
  let maxScore = 0;
  let rareMass = 0;
  for (const answer of answers) {
    const points = scoreEntry(answer, scoring);
    maxScore += points;
    if (isRare(answer.knownness, scoring)) rareMass += points;
  }
  return {
    answerCount: answers.length,
    maxScore,
    difficulty: maxScore === 0 ? 0 : rareMass / maxScore,
  };
}

export function curate(index: RhymeIndex, options: CurationOptions): CurationReport {
  const accentUnstable = options.accentUnstable ?? new Set<RhymeKey>();
  const blocked = options.blocked ?? new Map<string, string>();
  const scoring = options.scoring ?? DEFAULT_SCORING_CONFIG;
  const derivation = index.derivation;

  const families: FamilyEntry[] = [];
  const histogram = new Map<number, number>();
  const candidates: FamilyEntry[] = [];
  const dropped: DroppedEntry[] = [];

  for (const rhymeFamily of index.families().values()) {
    const { rhymeKey, members, mergedKeys } = rhymeFamily;
    const ranked = rankSeedWords(
      members.map((member) => member.word),
      index,
      rhymeKey,
    );
    const givenOnKey = ranked.find(
      (word) => !reachesKeyOnlyByAppended(index.readingsOf(word), [rhymeKey, ...mergedKeys]),
    );
    const representative = givenOnKey ?? ranked[0]!;
    const { answers, bonusWords } = splitFamily(rhymeFamily, representative);

    let nativeCount = 0;
    for (const member of members) {
      if (!derivation.isDerived(member.word)) nativeCount++;
    }

    const measured = measureAnswers(answers, scoring);

    const family: FamilyEntry = {
      rhymeKey,
      representative,
      answerCount: measured.answerCount,
      bonusCount: bonusWords.length,
      multiplePronunciations: index.isAmbiguous(representative),
      difficulty: measured.difficulty,
      nativeCount,
      mergedKeys,
    };
    families.push(family);
    histogram.set(family.answerCount, (histogram.get(family.answerCount) ?? 0) + 1);

    const note = blocked.get(representative);
    if (index.isUnconfirmedRhyme(representative)) {
      dropped.push({ rhymeKey, representative, reason: "unconfirmed-rhyme" });
    } else if (givenOnKey === undefined) {
      dropped.push({ rhymeKey, representative, reason: "appended-only" });
    } else if (note !== undefined) {
      dropped.push({ rhymeKey, representative, reason: "blocked", note });
    } else if (accentUnstable.has(rhymeKey)) {
      dropped.push({ rhymeKey, representative, reason: "accent-unstable" });
    } else if (family.answerCount < options.sizeBand.min) {
      dropped.push({ rhymeKey, representative, reason: "below-band" });
    } else if (family.answerCount > options.sizeBand.max) {
      dropped.push({ rhymeKey, representative, reason: "above-band" });
    } else if (family.nativeCount === 0) {
      dropped.push({ rhymeKey, representative, reason: "shadow-key" });
    } else {
      candidates.push(family);
    }
  }

  const byKey = (a: { rhymeKey: RhymeKey }, b: { rhymeKey: RhymeKey }) =>
    a.rhymeKey.localeCompare(b.rhymeKey);
  families.sort(byKey);
  candidates.sort(byKey);
  dropped.sort(byKey);
  return { families, histogram, candidates, dropped };
}
