import type { RhymeIndex, SeedWord } from "./rhymeIndex.ts";
import { Session } from "./session.ts";

/**
 * Raw Submissions, refusals included: a word rejected on Monday can only start
 * counting on Wednesday if it was written down.
 */
export interface PersistedSession {
  session: Session;
  submissions: readonly string[];
}

/** Yesterday's build writes a snapshot, and today's must recognise one it cannot read. */
const VERSION = 1;

const KEY_PREFIX = "rhyme-bee:session:";

export function snapshotKey(date: string): string {
  return `${KEY_PREFIX}${date}`;
}

export function snapshotDateOf(key: string): string | null {
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : null;
}

export function snapshot(persisted: PersistedSession, meta: { date: string }): string {
  const { session, submissions } = persisted;
  return JSON.stringify({
    version: VERSION,
    date: meta.date,
    seed: { word: session.seed.word, rhymeKey: session.seed.rhymeKey },
    submissions: [...submissions],
    ended: session.ended,
  });
}

export interface StoredSnapshot {
  version: number;
  date: string;
  seed: { word: string; rhymeKey: string };
  submissions: string[];
  ended: boolean;
}

/**
 * Replays the Submissions through the current index, so a stored verdict never
 * contradicts a rebuilt one. Every bad input gives a fresh Session, since all of
 * them really happen to storage a player's browser owns.
 */
export function resume(index: RhymeIndex, seed: SeedWord, raw: string | null): PersistedSession {
  const stored = readSnapshot(raw);
  // A mismatch is yesterday's Session under today's key, or the other reading of an ambiguous Seed Word;
  // replaying it would build a Puzzle the player never saw.
  if (
    stored === null ||
    stored.seed.word !== seed.word ||
    stored.seed.rhymeKey !== seed.rhymeKey
  ) {
    return replay(index, seed, [], false);
  }
  return replay(index, seed, stored.submissions, stored.ended);
}

export function readSnapshot(raw: string | null): StoredSnapshot | null {
  if (raw === null || raw === "") return null;

  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof value !== "object" || value === null) return null;
  const candidate = value as Partial<StoredSnapshot>;

  if (candidate.version !== VERSION) return null;
  if (typeof candidate.date !== "string") return null;
  if (typeof candidate.ended !== "boolean") return null;
  if (!Array.isArray(candidate.submissions)) return null;
  if (!candidate.submissions.every((word) => typeof word === "string")) return null;

  const seed = candidate.seed;
  if (typeof seed !== "object" || seed === null) return null;
  if (typeof seed.word !== "string" || typeof seed.rhymeKey !== "string") return null;

  return {
    version: candidate.version,
    date: candidate.date,
    seed: { word: seed.word, rhymeKey: seed.rhymeKey },
    submissions: candidate.submissions,
    ended: candidate.ended,
  };
}

function replay(
  index: RhymeIndex,
  seed: SeedWord,
  submissions: readonly string[],
  ended: boolean,
): PersistedSession {
  let session = Session.start(index, seed);
  // Each result is discarded on purpose: a resuming player must not be shown a burst of stale verdicts.
  for (const word of submissions) session = session.submit(word).session;
  // Last, because an ended Session declines every Submission.
  if (ended) session = session.end();
  return { session, submissions: [...submissions] };
}
