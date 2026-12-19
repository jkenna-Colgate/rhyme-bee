/** The one points function, shared by the Session and curation so the `1 − Difficulty` identity is exact (ADR-0007). */

/** One Rank as the ladder defines it; the Rank a player holds (`Rank` in `session.ts`) adds its index. */
export interface LadderRank {
  threshold: number;
  label: string;
}

/** Configuration with defaults, so the game can be tuned against real play without a code change. */
export interface ScoringConfig {
  /** An Answer is rare when its knownness sits below this cutoff. */
  rareKnownnessCutoff: number;
  /** Flat points a rare Answer earns on top of its length. */
  rareBonus: number;
  /** Ordered Ranks (ascending threshold); the player's Rank is the highest reached. */
  rankLadder: LadderRank[];
}

/**
 * Thresholds mirror Spelling Bee: the top named Rank at 70%, and 100% only for
 * every Answer. The labels are a rhymer's career, a seniority that sorts without
 * being taught. `Rhymster` is coined, with no second `e`, and Shakespeare is a
 * Proper Noun the game refuses as a Submission but not as praise. No Rank may
 * reach for bee imagery or rhyme quality: the game has one kind of rhyme.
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

/** The minimum an Answer must expose to be scored: its length and knownness. */
export interface Scorable {
  length: number;
  knownness: number | null;
}

/** The one notion of rare, shared by the rare bonus and Difficulty (ADR-0007). Every Answer has a knownness; the null guard is defensive. */
export function isRare(knownness: number | null, config: ScoringConfig): boolean {
  return knownness !== null && knownness < config.rareKnownnessCutoff;
}

/** The points an Answer is worth: length, plus a flat bonus when it is rare (ADR-0006). */
export function scoreEntry(entry: Scorable, config: ScoringConfig): number {
  return entry.length + (isRare(entry.knownness, config) ? config.rareBonus : 0);
}
