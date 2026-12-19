/**
 * Curation reads every Rhyme Key's family off the index's single traversal, so
 * there is no second opinion about who belongs to a key. What stays here is
 * curation's own work: the exclusion gates, the representative choice and the
 * Difficulty sum. Seed Words are keyed by Rhyme Key: `late` and `great` are one Puzzle.
 */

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
  /** Inclusive Answer-count band a shippable Puzzle must fall in. */
  sizeBand: { min: number; max: number };
  /** Rhyme Keys whose pronunciation is unstable across accents, excluded. */
  accentUnstable?: ReadonlySet<RhymeKey>;
  /** Representative word -> note explaining why the Seed is blocked. */
  blocked?: ReadonlyMap<string, string>;
  /** Difficulty is measured in Score, so retuning the rare bonus shifts the ranking (ADR-0007). Defaults to the shipped scoring. */
  scoring?: ScoringConfig;
}

export interface FamilyEntry {
  rhymeKey: RhymeKey;
  representative: string;
  answerCount: number;
  bonusCount: number;
  /** True if the representative has more than one pronunciation. */
  multiplePronunciations: boolean;
  /** `rareMass / maxScore` in 0…1 (ADR-0007); 0 for a family with no Answers. */
  difficulty: number;
  /** Members that are not a derived form of a word in another Rhyme Key; zero makes a Shadow Key (ADR-0008). */
  nativeCount: number;
  /** Rhyme Keys folded into this one as its Schwa Twin (ADR-0010), so a report can say which keys merged. */
  mergedKeys: RhymeKey[];
}

export type DropReason =
  | "below-band"
  | "above-band"
  | "accent-unstable"
  | "blocked"
  | "shadow-key"
  /** Every member is an Unconfirmed Rhyme somewhere, so none may be the Seed Word. */
  | "unconfirmed-rhyme";

export interface DroppedEntry {
  rhymeKey: RhymeKey;
  representative: string;
  reason: DropReason;
  note?: string;
}

export interface CurationReport {
  /** Every distinct Rhyme Key with its family size, sorted by Rhyme Key. */
  families: FamilyEntry[];
  /** Answer-count -> how many Rhyme Keys have that many Answers. */
  histogram: Map<number, number>;
  /** Families that fall in the size band and survive exclusions. */
  candidates: FamilyEntry[];
  /** Families excluded from candidacy, with the reason. */
  dropped: DroppedEntry[];
}

/**
 * The Seed Word for a Rhyme Key, which the player is shown and spoken (ADR-0002).
 * Ranked: native first (ADR-0008), then main stress on the Rhyme Key, then one
 * pronunciation (ADR-0001's pin), then best known, then shortest and alphabetical.
 * Main stress makes the rhyme heard the one the Puzzle is about (`cup`, not
 * `makeup`), and follows native because a family whose only main-stress words are
 * inflections (`breathtaking`) is better named by its native word. Shortest never
 * leads: abbreviations that hold wordhood are always shorter than their words.
 *
 * Before any of these, a word that is an Unconfirmed Rhyme on any key is ranked last
 * (ADR-0012 amended). It is not removed, because every family needs a name in the
 * report; a family so named is never a candidate nor a repair's Seed Word.
 */
export function chooseRepresentative(words: string[], index: RhymeIndex, rhymeKey: RhymeKey): string {
  return rankSeedWords(words, index, rhymeKey)[0]!;
}

/** Every word of a family in `chooseRepresentative`'s order, so a failing Seed Word goes to the next one it would pick. */
export function rankSeedWords(words: string[], index: RhymeIndex, rhymeKey: RhymeKey): string[] {
  const ranks = new Map(
    words.map((word) => [
      word,
      {
        unconfirmed: index.isUnconfirmedRhyme(word) ? 1 : 0,
        derived: index.derivation.isDerived(word) ? 1 : 0,
        secondary: carriesMainStress(index, word, rhymeKey) ? 0 : 1,
        ambiguous: index.isAmbiguous(word) ? 1 : 0,
        // Absent from the prevalence norms sorts last, not first.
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

/** True if a reading opens `rhymeKey` on the main stress (`cup` on `AH P`, not `makeup`); a Schwa Twin counts as the key. */
export function carriesMainStress(index: RhymeIndex, word: string, rhymeKey: RhymeKey): boolean {
  return index.readingsOf(word).some(({ pronunciation }) => {
    if (matchingPronunciation(rhymeKey, [pronunciation]) === null) return false;
    const opening = lastStressedIndex(pronunciation);
    return opening !== null && stressOf(pronunciation[opening]!) === 1;
  });
}

/** The default Answer-count band (ADR-0004), shared by `play.ts` and the web shell; `play` lets BAND_MIN / BAND_MAX override it. */
export const DEFAULT_PLAYABLE_BAND: { min: number; max: number } = { min: 20, max: 120 };

/**
 * The in-band Seed pool: candidates that survive every exclusion. The one draw
 * the `play` REPL and the web shell share; what each does with it stays in the
 * caller. Deterministic: `curate` sorts the candidates by Rhyme Key.
 */
export function playableSeeds(
  index: RhymeIndex,
  band: { min: number; max: number } = DEFAULT_PLAYABLE_BAND,
): FamilyEntry[] {
  return curate(index, { sizeBand: band }).candidates;
}

/**
 * A Puzzle's Answer count, maximum Score and Difficulty (ADR-0007). The curation
 * sweep and the Editor's Pass both measure through this, with the shared
 * `scoreEntry`, so "the Difficulty of this Puzzle" cannot mean two things.
 */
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
  // A family with no Answers (below-band) has no Score to divide.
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
  // Asked of the index: a member is derived only relative to the words and readings it holds (ADR-0008).
  const derivation = index.derivation;

  // One family per Rhyme Key. Membership, Tier and Seed Word exclusion are the
  // index's to define. Names are excluded upstream, so no Seed is a name.
  const families: FamilyEntry[] = [];
  const histogram = new Map<number, number>();
  const candidates: FamilyEntry[] = [];
  const dropped: DroppedEntry[] = [];

  for (const rhymeFamily of index.families().values()) {
    const { rhymeKey, members } = rhymeFamily;
    const representative = chooseRepresentative(
      members.map((member) => member.word),
      index,
      rhymeKey,
    );
    const { answers, bonusWords } = splitFamily(rhymeFamily, representative);

  // Every member counts, the representative too: a Shadow Key's whole family is derived.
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
      mergedKeys: rhymeFamily.mergedKeys,
    };
    families.push(family);
    histogram.set(family.answerCount, (histogram.get(family.answerCount) ?? 0) + 1);

    const note = blocked.get(representative);
    if (index.isUnconfirmedRhyme(representative)) {
      // The representative ranks a listed word last, so it is one only when the
      // whole family is listed, and a listed word never becomes a Seed Word.
      dropped.push({ rhymeKey, representative, reason: "unconfirmed-rhyme" });
    } else if (note !== undefined) {
      dropped.push({ rhymeKey, representative, reason: "blocked", note });
    } else if (accentUnstable.has(rhymeKey)) {
      dropped.push({ rhymeKey, representative, reason: "accent-unstable" });
    } else if (family.answerCount < options.sizeBand.min) {
      dropped.push({ rhymeKey, representative, reason: "below-band" });
    } else if (family.answerCount > options.sizeBand.max) {
      dropped.push({ rhymeKey, representative, reason: "above-band" });
    } else if (family.nativeCount === 0) {
      // In-band but a Shadow Key: the distinctness gate, orthogonal to the size gate (ADR-0008).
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
