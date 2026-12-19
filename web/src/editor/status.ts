/**
 * The status readout: whether the built Rhyme Index is stale, and whether the
 * files the Editor's Pass writes are committed. It reports and never acts; the
 * editor commits after reading a diff. The wire shapes live here because the
 * browser cannot import the script that builds them.
 */

/**
 * A mirror of `IndexStaleness` whose `input` is repo-relative: an absolute path
 * would carry the developer's username to the browser.
 */
export interface IndexStatus {
  stale: boolean;
  /** Null only when the artifact is current. */
  reason: "no-artifact" | "missing-input" | "input-newer" | null;
  /** The input that settled it, repo-relative, when an input settled it. */
  input: string | null;
}

/**
 * What git says about one written file. `unknown` is never folded into
 * `clean`: "could not ask" and "nothing to commit" must not be confused.
 * `ignored` stays so the screen says so if a blanket `.gitignore` rule ever
 * swallows a file that cannot be regenerated, as `*.csv` once did.
 */
export type WrittenFileState = "clean" | "uncommitted" | "ignored" | "absent" | "unknown";

export interface WrittenFileStatus {
  /** Repo-relative, forward slashes — the spelling `git status` prints. */
  path: string;
  state: WrittenFileState;
}

export interface EditorStatus {
  index: IndexStatus;
  /** One entry per path in `WRITTEN_FILES`, in that order. */
  written: WrittenFileStatus[];
}

/**
 * The files the pass must commit, shared by the endpoint and the screen. The
 * supplement and deferred queue are one heading because one add writes each
 * word to exactly one of them. Declines are listed though the build never reads
 * them: the file is the only record of those rulings.
 */
export interface WrittenGroup {
  /** The act, not the file: what writing these paths means. */
  title: string;
  /** Why it matters, for the screen. One sentence, in the domain's terms. */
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
    paths: ["data/supplement.dict", "data/deferred-readings.jsonl"],
  },
];

/** Every written path, in the order the endpoint answers with. */
export const WRITTEN_FILES: readonly string[] = WRITTEN_GROUPS.flatMap((group) => [...group.paths]);

/**
 * Whether Submit has work: a queued add, or rows written since the last
 * rebuild. Only `input-newer` counts, since `no-artifact` and `missing-input`
 * are facts a rebuild cannot fix. The endpoint enforces the same rule from its
 * own read of the disk. A status not yet arrived counts as not pending.
 */
export function pendingWork(queued: number, status: EditorStatus | null): boolean {
  return queued > 0 || status?.index.reason === "input-newer";
}
