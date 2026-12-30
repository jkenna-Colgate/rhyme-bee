/**
 * A Batch's looks: each one plays every Seed Word still without a result, has the
 * Judge rule on what it finds, lands the rulings, rebuilds the index and counts
 * the Trust failures. The run is saved before a look lands and after each step
 * from there, because a word once landed is an Answer and is not found again.
 */

import {
  candidateGame,
  keyCount,
  lookAttempt,
  trustFailures,
  trustVerdict,
  type BatchSeed,
  type KeyCount,
  type LookCandidate,
  type TrustResult,
} from "../../src/batch.ts";
import { parseDeclines } from "../../src/declines.ts";
import { judgeQuestion, readingReachesKey } from "../../src/judge.ts";
import { planJudging, rulingKey, type JudgeRulingRecord } from "../../src/judgeLanding.ts";
import type { RhymeKey } from "../../src/phonology.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import type { PuzzleContext, ScoringConfig } from "../../src/session.ts";
import { exampleRhyme, parsePlayerReply, playerPrompt, playWords, type SyntheticPlay } from "../../src/syntheticPlayer.ts";
import { standingLayers } from "../../src/tierOverride.ts";
import { sessionOn } from "./batchHunt.ts";
import {
  addCalls,
  addWrites,
  landJudgeLeg,
  noCalls,
  noWrites,
  readRulings,
  reportRuling,
  rhymeCalls,
  wordFacts,
  type JudgeCalls,
  type JudgeItem,
  type JudgeLeg,
  type LandedWrites,
} from "../judge/judgeRun.ts";
import { inParallel, type ModelReply } from "../judge/modelCall.ts";
import { holdingDataFiles, type DataFiles, type HeldLine } from "../shared/dataFiles.ts";
import type { BatchRun } from "./savedRun.ts";

interface RunOfLook {
  attempt: number;
  words: string[];
  keyCount: KeyCount;
  answeredBy: string[];
}

interface Look {
  look: number;
  runs: RunOfLook[];
  example: string | null;
  play?: Omit<SyntheticPlay, "submissions">;
  trustFailures?: string[];
  /** Rhymes not counted because the game accepts them as Bonus Words, by a knownness below the Answer line or an editor's Bonus Word verdict. */
  excused?: string[];
}

export interface Day {
  seed: BatchSeed;
  rhymeKey: RhymeKey;
  looks: Look[];
  failuresPerLook: number[];
  result?: TrustResult;
  /** Why the Batch has no result for the day: it did not pin, or the Batch stopped. */
  notChecked?: string;
}

/** What the looks have done so far. Plain data, since it is saved as JSON. */
export interface Looks {
  days: Day[];
  finished: number;
  /** The look the Judge has ruled on and whose Trust failures are not counted yet. */
  judged?: {
    /** The ruling on each of its Candidates, from this look or an earlier one. */
    records: JudgeRulingRecord[];
    /** What it writes to `data/`. Gone once all of it is written, so a line taken out by hand after that stays out. */
    unwritten?: HeldLine[];
  };
  calls: JudgeCalls & { player: number; tier: number };
  answeredBy: string[];
  rulings: (ReturnType<typeof reportRuling> & { look: number; landed: string | null })[];
  /** Every ruling the looks made or met: where the Judge's undecided rhymes are picked from. */
  rulingsMet: JudgeRulingRecord[];
  /** The rulings the looks made, not met: where the written-in words to Tier are picked from. */
  rulingsMade: JudgeRulingRecord[];
  writes: LandedWrites;
  /** Why the looks ended before every day had a result. */
  stopped: string | null;
}

export const newLooks = (block: readonly BatchSeed[]): Looks => ({
  days: block.map((seed) => ({ seed, rhymeKey: seed.rhymeKey, looks: [], failuresPerLook: [] })),
  finished: 0,
  calls: { player: 0, ...noCalls(), tier: 0 },
  answeredBy: [],
  rulings: [],
  rulingsMet: [],
  rulingsMade: [],
  writes: noWrites(),
  stopped: null,
});

/** Count a leg's calls and answering models into the run's. */
export function noteLeg(looks: Looks, leg: Pick<JudgeLeg, "calls" | "answeredBy">): void {
  addCalls(looks.calls, leg.calls);
  noteAnsweredBy(looks, leg.answeredBy);
}

function noteAnsweredBy(looks: Looks, models: readonly string[]): void {
  looks.answeredBy = [...new Set([...looks.answeredBy, ...models])].sort();
}

/** The Rhyme Index as last built. */
export interface BuiltIndex {
  now: () => RhymeIndex;
  /** Builds it from `data/`. Throws, and keeps the last, when the build fails. */
  rebuild: () => void;
}

export interface LookDeps {
  data: DataFiles;
  index: BuiltIndex;
  scoring: ScoringConfig;
  /** The most rhyme calls the Judge may make on one look before the looks stop. */
  maxJudgeCalls: number;
  play: (prompt: string, label: string) => Promise<ModelReply>;
  judge: (items: readonly JudgeItem[], label: string) => Promise<JudgeLeg>;
}

/** Plays the run's looks to the end, from wherever it was saved. */
export async function playLooks(run: BatchRun, deps: LookDeps): Promise<void> {
  const { looks, settings } = run.progress;
  if (run.resumed) {
    writeJudgedLook(run, deps);
    console.error("rebuilding the index with what the run has landed and anything changed in data/ since");
    deps.index.rebuild();
    countJudgedLook(run, deps);
  }
  while (!looks.stopped && looks.finished < settings.gate.n && unresolved(looks).length > 0) {
    const landed = await playAndJudge(run, deps);
    writeJudgedLook(run, deps);
    if (landed) {
      console.error("rebuilding the index with what landed");
      deps.index.rebuild();
    }
    countJudgedLook(run, deps);
  }
  for (const d of unresolved(looks)) d.notChecked = looks.stopped ? "the Batch stopped before its verdict" : "no verdict was reached";
}

const unresolved = (looks: Looks): Day[] => looks.days.filter((d) => !d.result && !d.notChecked);

/** Saves the look as judged, with what it will write, and says whether any of that is an input of the index. */
async function playAndJudge(run: BatchRun, deps: LookDeps): Promise<boolean> {
  const { looks } = run.progress;
  const { data } = deps;
  const lookNo = looks.finished + 1;
  await playEveryDay(run, deps, lookNo);

  const index = deps.index.now();
  const looked = playedIn(looks, lookNo);
  const items: JudgeItem[] = looked.flatMap(({ day, play }) =>
    play.candidates.map((c) => {
      const word = c.word.trim().toLowerCase();
      return { word, seedWord: day.seed.seedWord, rhymeKey: day.rhymeKey, question: judgeQuestion(wordFacts(index, word), day.rhymeKey) };
    }));
  const { send, ruledBefore } = planJudging(items, readRulings(data), parseDeclines(data.declines.text()));
  const calls = rhymeCalls(send);
  console.error(`${items.length} Candidates, ${send.filter((i) => "ask" in i.question).length} for the Judge (${ruledBefore.length} ruled on before): ${calls} rhyme calls, then the wordhood question for any that would act`);
  if (calls > deps.maxJudgeCalls) {
    looks.stopped = `look ${lookNo}: the Judge's rhyme leg would take ${calls} calls, over --max-judge-calls ${deps.maxJudgeCalls}`;
    for (const { day } of looked) day.notChecked = `the Batch stopped before judging look ${lookNo}`;
    return false;
  }

  const leg = await deps.judge(send, run.label(`look-${lookNo}`));
  noteLeg(looks, leg);
  const holding = holdingDataFiles(data.folder);
  const landings = landJudgeLeg(leg, { model: run.progress.settings.judge.id, date: run.progress.date, data: holding.data });
  addWrites(looks.writes, landings);
  const records = new Map([...landings.records, ...ruledBefore.map((r) => r.record)].map((r) => [rulingKey(r.word, r.rhymeKey), r]));
  looks.rulingsMet.push(...records.values());
  looks.rulingsMade.push(...landings.records);
  looks.rulings.push(...leg.items.map((j) => ({ ...reportRuling(j), look: lookNo, landed: records.get(rulingKey(j.word, j.rhymeKey))?.landed ?? null })));
  looks.judged = { records: [...records.values()], unwritten: holding.lines };
  run.save();
  return landings.readings.length > 0 || landings.unconfirmedRhymes.length > 0;
}

/** Plays each unresolved day, and an off-key run once more. */
async function playEveryDay(run: BatchRun, deps: LookDeps, lookNo: number): Promise<void> {
  const { looks, settings } = run.progress;
  const index = deps.index.now();
  const active = unresolved(looks);
  console.error(`\nlook ${lookNo}: ${active.length} Seed Words`);

  let toPlay: { day: Day; look: Look; context: PuzzleContext }[] = [];
  for (const day of active) {
    const context = sessionOn(index, day.seed.seedWord, day.seed.rhymeKey, deps.scoring);
    if ("failed" in context) {
      day.notChecked = `does not pin to its Rhyme Key: ${context.failed}`;
      continue;
    }
    day.rhymeKey = context.seed.rhymeKey;
    const look: Look = { look: lookNo, runs: [], example: exampleRhyme(context, index) };
    day.looks.push(look);
    toPlay.push({ day, look, context });
  }

  for (let attempt = 1; toPlay.length > 0; attempt++) {
    const replies = await inParallel(toPlay.map(({ look, context }) => () =>
      deps.play(playerPrompt(context.seed.word, context.puzzle.seedRespelling, look.example), run.label(`look-${lookNo}.try-${attempt}`))));
    process.stderr.write("\n");
    toPlay = toPlay.filter(({ day, look, context }, i) => {
      const reply = replies[i]!;
      looks.calls.player++;
      if (reply.cached) looks.calls.fromCache++;
      noteAnsweredBy(looks, reply.answeredBy);
      const words = parsePlayerReply(reply.text);
      look.runs.push({
        attempt, words, answeredBy: reply.answeredBy,
        keyCount: keyCount(words, context.seed.rhymeKey, (w) => index.rhymeKeysOf(w), settings.offKeyRatio),
      });
      const next = lookAttempt(look.runs.map((r) => r.keyCount.offKey));
      if (next === "keep") {
        const { submissions: _, ...play } = playWords(context, words);
        look.play = play;
      } else if (next === "untested") day.result = "untested";
      return next === "re-run";
    });
  }
}

/** The days whose run was kept in this look, which are those it is counted on. */
const playedIn = (looks: Looks, lookNo: number) =>
  looks.days.flatMap((day) => {
    const look = day.looks.at(-1);
    return look?.look === lookNo && look.play ? [{ day, look, play: look.play }] : [];
  });

function writeJudgedLook(run: BatchRun, { data }: LookDeps): void {
  const { judged } = run.progress.looks;
  if (!judged?.unwritten) return;
  data.writeHeld(judged.unwritten);
  delete judged.unwritten;
  run.save();
}

/** Counts each day's Trust failures on what the game now does with the look's Candidates, and gives the gate's verdict. */
function countJudgedLook(run: BatchRun, { data, index }: LookDeps): void {
  const { looks, settings } = run.progress;
  if (!looks.judged) return;
  const records = new Map(looks.judged.records.map((r) => [rulingKey(r.word, r.rhymeKey), r]));
  const tierLayers = standingLayers(data.tierOverrides.text(), data.tierMoves.text());
  for (const { day, look, play } of playedIn(looks, looks.finished + 1)) {
    const seed = { word: day.seed.seedWord, rhymeKey: day.rhymeKey };
    const candidates: LookCandidate[] = play.candidates.map((c) => {
      const r = records.get(rulingKey(c.word, day.rhymeKey));
      if (!r) return { word: c.word };
      return {
        word: c.word,
        ruling: { verdict: r.verdict, reachesKey: r.verdict === "rhyme" && readingReachesKey(r.reading, r.rhymeKey), landed: r.landed },
        game: candidateGame(index.now().adjudicate(seed, c.word), tierLayers(c.word).verdict),
      };
    });
    const trust = trustFailures(candidates, index.now().knownnessThreshold);
    look.trustFailures = trust.failures;
    look.excused = trust.excused;
    day.failuresPerLook.push(trust.failures.length);
    const verdict = trustVerdict(day.failuresPerLook, settings.gate);
    if (verdict !== "look-again") day.result = verdict;
    console.error(
      `  ${day.seed.seedWord}: ${trust.failures.length} Trust failures${trust.failures.length ? ` (${trust.failures.join(", ")})` : ""}` +
      `${trust.excused.length ? `, ${trust.excused.length} excused as Bonus Words players would not come up with (${trust.excused.join(", ")})` : ""}` +
      `${day.result ? `, ${day.result}` : ""}`,
    );
  }
  looks.finished++;
  delete looks.judged;
  run.save();
}
