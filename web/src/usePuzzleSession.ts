/**
 * Holds one Session and the Daily Puzzle's persistence. What is stored is the
 * raw Submissions in order, never the verdicts, so a resume replays them
 * through today's judge and a word wrongly refused last week counts on its own.
 * Only the Daily Puzzle is saved: Free Play and the Tutorial have no date to key on.
 */

import { useCallback, useState } from "react";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { Session, type SubmissionResult } from "../../src/session.ts";
import { resume, snapshot, snapshotKey } from "../../src/sessionSnapshot.ts";
import type { OpeningPuzzle, PuzzleKind } from "./bootPuzzle.ts";

export type { OpeningPuzzle, PuzzleKind };

export interface PuzzleSession {
  session: Session;
  /** The transient "what just happened" of the most recent Submission. */
  last: SubmissionResult | null;
  /**
   * Increments per Submission, so the view can re-key its flashes. A resume does
   * not advance it, so a returning player sees no burst of stale verdicts.
   */
  seq: number;
  /** Increments each time a different Puzzle is opened, and never per Submission. */
  puzzleSeq: number;
  /** Which kind of Puzzle is being played, which is what the view labels it as. */
  kind: PuzzleKind;
  submit: (raw: string) => void;
  /** The ending is persisted, so a reload cannot un-end it and hand over the answer sheet. */
  reveal: () => void;
  /** Takes a whole `OpeningPuzzle`, since its kind and date decide whether the next Session is saved. */
  newPuzzle: (opening: OpeningPuzzle) => void;
}

/** The Submission log moves with the Session, so it can never drift from it. */
interface Play {
  session: Session;
  submissions: readonly string[];
  kind: PuzzleKind;
  date: string | null;
}

/** A locked-down Safari throws on `localStorage` access; a blocked store costs the resume, never the Puzzle. */
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, raw: string): void {
  try {
    window.localStorage.setItem(key, raw);
  } catch {
    // Private browsing and a full quota both land here. Nothing to do: the
    // Session in memory is unaffected and the game plays on.
  }
}

function save(play: Play): void {
  if (play.date === null) return;
  write(
    snapshotKey(play.date),
    snapshot({ session: play.session, submissions: play.submissions }, { date: play.date }),
  );
}

/** Open the Puzzle: resume the day's saved Session, or start a fresh one. */
function open(index: RhymeIndex, opening: OpeningPuzzle): Play {
  if (opening.date === null) {
    return {
      session: Session.start(index, opening.seed),
      submissions: [],
      kind: opening.kind,
      date: null,
    };
  }
  // `resume` is total: absent, corrupt and stale snapshots all come back as a
  // fresh Session, so there is nothing here to branch on.
  const resumed = resume(index, opening.seed, read(snapshotKey(opening.date)));
  return {
    session: resumed.session,
    submissions: resumed.submissions,
    kind: opening.kind,
    date: opening.date,
  };
}

export function usePuzzleSession(index: RhymeIndex, opening: OpeningPuzzle): PuzzleSession {
  const [play, setPlay] = useState<Play>(() => open(index, opening));
  const [last, setLast] = useState<SubmissionResult | null>(null);
  const [seq, setSeq] = useState(0);
  const [puzzleSeq, setPuzzleSeq] = useState(0);

  const submit = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      if (trimmed === "") return;
      const applied = play.session.submit(trimmed);
      // An ended Session declines with a null result: nothing happened, so leave
      // the last feedback alone rather than flashing an empty one. The view stops
      // rendering the entry control at that point, so this is a backstop.
      if (applied.result === null) return;
      // The Submission is logged whether it landed or not. A refusal changes no
      // state, but it is exactly what has to be replayed for a corrected judge to
      // reach it later; that is the whole of healing.
      const next: Play = {
        ...play,
        session: applied.session,
        submissions: [...play.submissions, trimmed],
      };
      setPlay(next);
      save(next);
      setLast(applied.result);
      setSeq((n) => n + 1);
    },
    [play],
  );

  const reveal = useCallback(() => {
    const next: Play = { ...play, session: play.session.end() };
    setPlay(next);
    save(next);
    setLast(null);
    setSeq((n) => n + 1);
  }, [play]);

  const newPuzzle = useCallback(
    (next: OpeningPuzzle) => {
      // `open` resumes the Daily Puzzle and leaves the saved Session alone on a Free Play draw.
      setPlay(open(index, next));
      setLast(null);
      setSeq((n) => n + 1);
      setPuzzleSeq((n) => n + 1);
    },
    [index],
  );

  return {
    session: play.session,
    last,
    seq,
    puzzleSeq,
    kind: play.kind,
    submit,
    reveal,
    newPuzzle,
  };
}
