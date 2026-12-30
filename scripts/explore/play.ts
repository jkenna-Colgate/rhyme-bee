import { createInterface } from "node:readline";
import { DEFAULT_PLAYABLE_BAND, playableSeeds, type FamilyEntry } from "../../src/curation.ts";
import type { SeedWord } from "../../src/rhymeIndex.ts";
import { isAccepted, REJECTION_MESSAGE } from "../../src/verdict.ts";
import { loadIndex } from "../shared/loadIndex.ts";
import { DAYS, parsePlayArgs, type PlayArgs } from "./playArgs.ts";
import { Session, type SubmissionResult } from "../../src/session.ts";

const index = loadIndex();

const BAND_MIN = Number(process.env.BAND_MIN ?? DEFAULT_PLAYABLE_BAND.min);
const BAND_MAX = Number(process.env.BAND_MAX ?? DEFAULT_PLAYABLE_BAND.max);

const candidates = playableSeeds(index, { min: BAND_MIN, max: BAND_MAX });
if (candidates.length === 0) {
  console.error(`No in-band candidates in [${BAND_MIN}, ${BAND_MAX}]. Widen the band.`);
  process.exit(1);
}

const byDifficulty = [...candidates].sort((a, b) => a.difficulty - b.difficulty);
const { buckets, dayByKey } = bucketByQuantile(byDifficulty, DAYS);

let args: PlayArgs;
try {
  args = parsePlayArgs(process.argv.slice(2));
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
const chosen = selectSeed(args);
let session = Session.start(index, chosen.seed);

printBanner(session, chosen.family);

const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
rl.prompt();

rl.on("line", (line) => {
  const submission = line.trim();
  if (submission === "") {
    rl.prompt();
    return;
  }
  if (submission === ":quit" || submission === ":q") {
    rl.close();
    return;
  }

  const applied = session.submit(submission);
  session = applied.session;
  if (applied.result !== null) printSubmission(session, applied.result);
  rl.prompt();
});

rl.on("close", () => {
  printFinish(session);
  process.exit(0);
});

interface Selection {
  seed: string | SeedWord;
  family?: FamilyEntry;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function selectSeed(args: PlayArgs): Selection {
  if (args.seed !== undefined) {
    let pinned: SeedWord;
    try {
      pinned = index.pinSeed(args.seed);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    const family = candidates.find((c) => c.rhymeKey === pinned.rhymeKey);
    return { seed: pinned, family };
  }
  if (args.day !== undefined) {
    const bucket = buckets[args.day - 1]!;
    if (bucket.length === 0) fail(`No candidates in day ${args.day}. Widen the band.`);
    const family = pickRandom(bucket);
    return { seed: family.representative, family };
  }
  const family = pickRandom(candidates);
  return { seed: family.representative, family };
}

function bucketByQuantile(
  sorted: FamilyEntry[],
  days: number,
): { buckets: FamilyEntry[][]; dayByKey: Map<string, number> } {
  const n = sorted.length;
  const buckets: FamilyEntry[][] = [];
  const dayByKey = new Map<string, number>();
  for (let d = 0; d < days; d++) {
    const bucket = sorted.slice(Math.floor((d * n) / days), Math.floor(((d + 1) * n) / days));
    buckets.push(bucket);
    for (const family of bucket) dayByKey.set(family.rhymeKey, d + 1);
  }
  return { buckets, dayByKey };
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

function printBanner(session: Session, family: FamilyEntry | undefined): void {
  const { puzzle, maxScore } = session;
  console.log("");
  console.log(`  Seed Word:  ${puzzle.seed.word}  —  spoken "${puzzle.seedRespelling}"`);
  console.log(`  Find words that rhyme with it.`);
  console.log(`  ${puzzle.answers.length} Answers · max Score ${maxScore}`);
  console.log(`  ${tierLine(family)}`);
  console.log(`  (replay this Puzzle:  npm run play -- --seed=${puzzle.seed.word})`);
  console.log(`  Type a word, or :quit to finish and reveal the misses.`);
  console.log("");
}

function tierLine(family: FamilyEntry | undefined): string {
  if (family === undefined) return `Difficulty: off-schedule (not an in-band candidate)`;
  const day = dayByKey.get(family.rhymeKey);
  const dayLabel =
    day === undefined ? "" : `  ·  Day ${day} of ${DAYS} (1 easiest … ${DAYS} hardest)`;
  return `Difficulty ${family.difficulty.toFixed(2)}${dayLabel}`;
}

function printSubmission(session: Session, result: SubmissionResult): void {
  const { verdict, word, scoreDelta } = result;
  if (!isAccepted(verdict)) {
    console.log(`  ✗ ${word} — ${REJECTION_MESSAGE[verdict.reason]}`);
    return;
  }

  const badge = verdict.outcome === "answer" ? "✓ ANSWER" : "★ BONUS ";
  const current = session.rank();
  const { found, totalAnswers, foundBonus } = session.progress();
  console.log(
    `  ${badge} ${word} (+${scoreDelta})  ` +
      `Score ${session.score()}/${session.maxScore}  ` +
      `Rank ${current.label}  ·  Answers ${found}/${totalAnswers} · Bonus ${foundBonus}`,
  );
  if (result.rankChange) {
    console.log(`  *** New Rank: ${result.rankChange.to.label}! ***`);
  }
}

function printFinish(session: Session): void {
  const today = new Date().toISOString().slice(0, 10);
  const result = session.toResult({ date: today });
  console.log("");
  console.log("  ── Final ──────────────────────────────────");
  console.log(`  Seed Word:   ${result.seed}`);
  console.log(`  Final Score: ${result.finalScore}/${session.maxScore}`);
  console.log(`  Final Rank:  ${result.finalRank.label}`);
  console.log(`  Answers:     ${result.found}/${result.totalAnswers}`);

  const missed = session.missedAnswers();
  if (session.outcome() === "complete") {
    console.log(`  You found every Answer. Perfect game.`);
  } else {
    console.log(`  Missed Answers (${missed.length}):`);
    for (const answer of missed) {
      console.log(`    ${answer.word}  —  "${answer.respelling}"`);
    }
  }

  const missedBonus = session.missedBonusWords();
  if (missedBonus.length > 0) {
    console.log(`  Bonus Words you missed (${missedBonus.length}):`);
    for (const bonus of missedBonus) {
      console.log(`    ★ ${bonus.word}  —  "${bonus.respelling}"`);
    }
  }
  console.log("");
}
