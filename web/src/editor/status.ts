/** The wire shapes live here because the browser cannot import the Node code that builds them. */

export interface IndexStatus {
  stale: boolean;
  reason: "no-artifact" | "missing-input" | "input-newer" | null;
  /**
   * Repo-relative, never `IndexStaleness`'s absolute path, which carries the developer's username.
   */
  input: string | null;
}

/**
 * `unknown` is never folded into `clean`: "could not ask" and "nothing to commit" must not be
 * confused. `ignored` is here because a blanket `*.csv` rule once swallowed a file that cannot be
 * regenerated.
 */
export type WrittenFileState = "clean" | "uncommitted" | "ignored" | "absent" | "unknown";

export interface WrittenFileStatus {
  /** Repo-relative, forward slashes, the spelling `git status` prints. */
  path: string;
  state: WrittenFileState;
}

export interface EditorStatus {
  index: IndexStatus;
  written: WrittenFileStatus[];
}

export interface WrittenGroup {
  title: string;
  blurb: string;
  paths: readonly string[];
}

export const WRITTEN_GROUPS: readonly WrittenGroup[] = [
  {
    title: "Retrieval overrides",
    blurb: "Every Tier verdict the pass has recorded. It can never be regenerated.",
    paths: ["data/tier-overrides.csv"],
  },
  {
    title: "Demotions",
    blurb: "The words the pass took wordhood from — names, abbreviations, junk.",
    paths: ["data/demotions.txt"],
  },
  {
    title: "Declines",
    blurb: "The Candidates the pass considered and rejected. Nothing derives it.",
    paths: ["data/declines.txt"],
  },
  {
    title: "Pronunciation supplement",
    blurb: "The readings adds wrote, and the words no reading could be composed for.",
    paths: ["data/supplement.csv", "data/deferred-readings.jsonl"],
  },
  {
    title: "Unconfirmed Rhymes",
    blurb: "What the Judge ruled a Rhyme and nobody has confirmed. A Decline takes its line out.",
    paths: ["data/unconfirmed-rhymes.txt"],
  },
  {
    title: "Schedule",
    blurb: "The Seed Word each date holds. A rebuild repairs a day that no longer pins.",
    paths: ["data/schedule.json"],
  },
];

export const WRITTEN_FILES: readonly string[] = WRITTEN_GROUPS.flatMap((group) => [...group.paths]);

/**
 * Only `input-newer` counts: a rebuild cannot supply a missing input, and with no index built there
 * is no day on screen to Submit from. A status not yet arrived counts as not pending.
 */
export function pendingWork(queued: number, status: EditorStatus | null): boolean {
  return queued > 0 || status?.index.reason === "input-newer";
}
