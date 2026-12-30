/** The one points function, shared by the Session and curation so the `1 − Difficulty` identity is exact (ADR-0007). */

export interface LadderRank {
  threshold: number;
  label: string;
}

export interface ScoringConfig {
  rareKnownnessCutoff: number;
  rareBonus: number;
  /** Ascending by threshold. */
  rankLadder: LadderRank[];
}

/**
 * Thresholds mirror Spelling Bee: the top named Rank at 70%, and 100% only for
 * every Answer. `Rhymster` is coined, with no second `e`, and Shakespeare is a
 * Proper Noun the game refuses as a Submission but not as praise. No Rank may reach
 * for bee imagery or rhyme quality: only one kind of rhyme scores.
 */
export const DEFAULT_RANK_LADDER: LadderRank[] = [
  { threshold: 0, label: "Beginner" },
  { threshold: 2, label: "First Verse" },
  { threshold: 5, label: "Budding Poet" },
  { threshold: 8, label: "Rhymster" },
  { threshold: 15, label: "Silver Tongue" },
  { threshold: 25, label: "Troubadour" },
  { threshold: 40, label: "Bard" },
  { threshold: 50, label: "Wordsmith" },
  { threshold: 70, label: "Laureate" },
  { threshold: 100, label: "Shakespeare" },
];

/** The rare line keeps the rare share of Answers at 9% above the Answer line (ADR-0006 amended). */
export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  rareKnownnessCutoff: 1.278,
  rareBonus: 2,
  rankLadder: DEFAULT_RANK_LADDER,
};

export interface Scorable {
  length: number;
  knownness: number | null;
}

export function isRare(knownness: number | null, config: ScoringConfig): boolean {
  return knownness !== null && knownness < config.rareKnownnessCutoff;
}

export function scoreEntry(entry: Scorable, config: ScoringConfig): number {
  return entry.length + (isRare(entry.knownness, config) ? config.rareBonus : 0);
}
