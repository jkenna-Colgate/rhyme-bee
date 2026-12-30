import { chooseRepresentative } from "./curation.ts";
import type { RhymeIndex } from "./rhymeIndex.ts";
import { applySubmission, emptyPlayState, rank, score, type PuzzleContext, type SubmissionResult } from "./session.ts";
import type { RejectionReason, Verdict } from "./verdict.ts";

/** A Batch's player also gets one example rhyme, which steadied runs that misheard and cost nothing measurable on the rest (#252). */
export function playerPrompt(seedWord: string, respelling: string, example?: string | null): string {
  return [
    `You are playing a daily word game called Rhyming Bee. You are an ordinary adult American player:`,
    `not a poet, no rhyming dictionary, no internet. The game shows you one word and reads it aloud:`,
    ``,
    `  "${seedWord}" (pronounced ${respelling})`,
    ...(example ? [``, `It rhymes with "${example}", for example.`] : []),
    ``,
    `Type in as many real English words as you can that rhyme with it. Names don't count.`,
    `Play the way you really would: write every word you would come up with and type in during a relaxed`,
    `session of about fifteen minutes, and stop when you would run out of ideas.`,
    `Output only the words, one per line, lowercase, nothing else.`,
  ].join("\n");
}

export function exampleRhyme(context: PuzzleContext, index: RhymeIndex): string | null {
  const others = context.puzzle.answers.map((a) => a.word).filter((w) => w !== context.seed.word);
  return others.length ? chooseRepresentative(others, index, context.seed.rhymeKey) : null;
}

export function parsePlayerReply(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((w) => w.trim().toLowerCase().replace(/^[-*\d.\s]+/, ""))
    .filter((w) => /^[a-z' -]+$/.test(w));
}

export interface PlayCandidate {
  word: string;
  verdict: Verdict;
}

export interface SyntheticPlay {
  submissions: SubmissionResult[];
  candidates: PlayCandidate[];
  score: number;
  maxScore: number;
  share: number;
  rank: string;
}

const NOT_ATTEMPTED: ReadonlySet<RejectionReason> = new Set(["already-submitted", "is-the-seed-word", "malformed"]);

export function playWords(context: PuzzleContext, words: readonly string[]): SyntheticPlay {
  let state = emptyPlayState;
  const submissions: SubmissionResult[] = [];
  for (const word of words) {
    const next = applySubmission(context, state, word);
    state = next.state;
    if (next.result) submissions.push(next.result);
  }
  const candidates = submissions
    .filter((s) => s.verdict.outcome !== "answer" && !(s.verdict.outcome === "rejected" && NOT_ATTEMPTED.has(s.verdict.reason)))
    .map((s) => ({ word: s.word, verdict: s.verdict }));
  const reached = score(context, state);
  return {
    submissions,
    candidates,
    score: reached,
    maxScore: context.maxScore,
    share: context.maxScore ? reached / context.maxScore : 0,
    rank: rank(context, state).label,
  };
}
