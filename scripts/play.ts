/**
 * A playable terminal REPL over one real Puzzle.
 *
 *   npm run play                         # a random in-band Puzzle
 *   npx tsx scripts/play.ts --day 3      # a Puzzle of weekday-3 Difficulty
 *   npx tsx scripts/play.ts --seed book  # a specific Seed Word
 *
 * On PowerShell, pass flags through tsx, not `npm run` (`docs/powershell.md`).
 * `BAND_MIN` / `BAND_MAX` set the size band the Seed is drawn from. `--day 1..7`
 * draws from seven quantile buckets of Difficulty (ADR-0007), to feel whether
 * the metric tracks how hard a Puzzle plays. `:quit` or Ctrl-D takes the Reveal.
 */

import { createInterface } from "node:readline";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PLAYABLE_BAND, playableSeeds, type FamilyEntry } from "../src/curation.ts";
import { loadRhymeIndex } from "../src/loader.ts";
import type { SeedWord } from "../src/rhymeIndex.ts";
import { isAccepted, REJECTION_MESSAGE } from "../src/verdict.ts";
import { indexArtifactPath } from "./indexArtifact.ts";
import { DAYS, parsePlayArgs, type PlayArgs } from "./playArgs.ts";
import { Session, type SubmissionResult } from "../src/session.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const index = loadRhymeIndex(indexArtifactPath(resolve(root, "dist-data")));

const BAND_MIN = Number(process.env.BAND_MIN ?? DEFAULT_PLAYABLE_BAND.min);
const BAND_MAX = Number(process.env.BAND_MAX ?? DEFAULT_PLAYABLE_BAND.max);

const candidates = playableSeeds(index, { min: BAND_MIN, max: BAND_MAX });
if (candidates.length === 0) {
  console.error(`No in-band candidates in [${BAND_MIN}, ${BAND_MAX}]. Widen the band.`);
  process.exit(1);
}

// `dayByKey` lets the banner name the tier of whatever Puzzle is played, however chosen.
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
  // `null` means an ended Session declined the word, which cannot happen before the way out.
  if (applied.result !== null) printSubmission(session, applied.result);
  rl.prompt();
});

rl.on("close", () => {
  // `:quit` is the Reveal; the process exits, which is all "the Session ends" means here.
  printFinish(session);
  process.exit(0);
});

// --- selection (thin wiring over the tested Difficulty metric and session) -----

interface Selection {
  seed: string | SeedWord;
  /** The in-band candidate being played, if the Seed is one, for the tier line. */
  family?: FamilyEntry;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Precedence: explicit `--seed` > `--day` bucket draw > random in-band candidate. */
function selectSeed(args: PlayArgs): Selection {
  if (args.seed !== undefined) {
    let pinned: SeedWord;
    try {
      pinned = index.pinSeed(args.seed);
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error));
    }
    // Match the candidate sharing this Rhyme Key, if any, so the banner can name
    // its tier; an off-schedule Seed still plays, just without one.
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

/** Each boundary is `floor(d · n / days)`, so with n ≥ days every bucket is populated, whatever the distribution. */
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

// --- presentation (no game logic; every value comes from the session core) -----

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

/** The Difficulty / weekday tier of the Puzzle being played, for the banner. */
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
    // The player-facing line from the shared table, not the machine reason.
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

  // A Puzzle may have no Bonus Words, or the player may have found every one.
  const missedBonus = session.missedBonusWords();
  if (missedBonus.length > 0) {
    console.log(`  Bonus Words you missed (${missedBonus.length}):`);
    for (const bonus of missedBonus) {
      console.log(`    ★ ${bonus.word}  —  "${bonus.respelling}"`);
    }
  }
  console.log("");
}
