/**
 * The terminal's rendering of the Editor's Pass read: a day's Answers and Bonus
 * Words in alphabetical columns, for scanning against a third-party rhyme list.
 * Writes nothing; an audition prints a schedule line to paste, since the
 * Schedule is hand-edited (ADR-0012). The day is a value from `editorDay.ts`;
 * its failure cases become a non-zero exit here.
 */

import { resolve } from "node:path";
import { measureAnswers } from "../src/curation.ts";
import { loadRhymeIndex } from "../src/loader.ts";
import type { RhymeIndex, SeedWord } from "../src/rhymeIndex.ts";
import type {
  DayDrift,
  PuzzleFacts,
  Schedule,
  SizeBand,
} from "../src/schedule.ts";
import { readScheduledDay, type UnpinnableDayReadout } from "./editorDay.ts";
import { indexArtifactPath } from "./indexArtifact.ts";
import { fail, message, root } from "./editorShell.ts";

/** Loaded on first use: `add` never needs it, and the artifact is megabytes. */
let loaded: RhymeIndex | undefined;
function builtIndex(): RhymeIndex {
  loaded ??= loadRhymeIndex(indexArtifactPath(resolve(root, "dist-data")));
  return loaded;
}

// --- the two readouts ----------------------------------------------------------

/** One scheduled day, checked against the bands it was dealt from. */
export function readDay(schedule: Schedule, date: string): void {
  // Unopened: a date off the run is answered without reading the artifact.
  const readout = readScheduledDay(builtIndex, schedule, date);

  if (readout.outcome === "not-scheduled") {
    fail(
      `No Daily Puzzle scheduled for ${date}. ` +
        `The Schedule begins on ${readout.firstDate}.`,
    );
  }
  if (readout.outcome === "unpinnable") failDisagreement(readout);

  console.log("");
  console.log(`  ${readout.date}  ${readout.weekday}  ·  week ${readout.week}`);
  printPuzzle(readout.seedRespelling, readout.seed, readout.rhymeKey);
  printFigures(readout.facts, readout.drift.sizeBand, readout.drift);
  printDrift(readout.drift);
  printWords(readout.answers, readout.bonusWords);
}

/** A Seed Word off the schedule, read before committing to it, with a pasteable entry so the Rhyme Key is not hand-typed. */
export function audition(schedule: Schedule, seed: string): void {
  let pinned: SeedWord;
  try {
    pinned = builtIndex().pinSeed(seed);
  } catch (error) {
    fail(message(error));
  }
  const puzzle = builtIndex().buildPuzzle(pinned);
  const facts = measureAnswers(puzzle.answers);

  console.log("");
  console.log(`  audition  ·  not on the schedule`);
  printPuzzle(puzzle.seedRespelling, pinned.word, pinned.rhymeKey);
  printFigures(facts, schedule.band, null);
  console.log("");
  console.log(`  Paste over the four fields of the day you are replacing:`);
  console.log(`    "seed": ${JSON.stringify(pinned.word)},`);
  console.log(`    "rhymeKey": ${JSON.stringify(pinned.rhymeKey)},`);
  console.log(`    "answerCount": ${facts.answerCount},`);
  console.log(`    "difficulty": ${Number(facts.difficulty.toFixed(4))}`);
  printWords(puzzle.answers, puzzle.bonusWords);
}

// --- printing (no game logic; every figure comes from the tested core) ---------

/** All a word list needs to be printed as columns. */
interface Listable {
  word: string;
}

function printPuzzle(respelling: string, seed: string, rhymeKey: string): void {
  console.log("");
  console.log(`  Seed Word:  ${seed}  —  spoken "${respelling}"`);
  console.log(`  Rhyme Key:  ${rhymeKey}`);
}

/**
 * The three figures the day was dealt on. A long session and a hard one are
 * different things, so the Answer count and the Difficulty are shown against
 * their own bands rather than run together.
 */
function printFigures(facts: PuzzleFacts, size: SizeBand | undefined, drift: DayDrift | null): void {
  const band = drift?.weekdayBand;
  console.log("");
  console.log(
    `  Answers ${facts.answerCount}${size ? ` (band ${size.min}–${size.max})` : ""}` +
      `  ·  max Score ${facts.maxScore}`,
  );
  console.log(
    `  Difficulty ${facts.difficulty.toFixed(4)}` +
      (band ? `  (${band.weekday} band ${band.min.toFixed(4)}–${band.max.toFixed(4)})` : ""),
  );
  if (drift !== null) {
    console.log(
      `  recorded:  ${drift.recorded.answerCount} Answers  ·  ` +
        `Difficulty ${drift.recorded.difficulty.toFixed(4)}`,
    );
  }
}

const DRIFT_MESSAGE: Record<DayDrift["reasons"][number], string> = {
  "answer-count-out-of-band": "Answer count is outside the size band this day was dealt from",
  "difficulty-out-of-band": "Difficulty is outside its weekday's band",
};

function printDrift(drift: DayDrift): void {
  if (!drift.drifted) return;
  console.log("");
  for (const reason of drift.reasons) console.log(`  DRIFTED: ${DRIFT_MESSAGE[reason]}.`);
  console.log(`  Band membership is advisory after review (ADR-0012) — this is for your eye.`);
}

/** Typed on the one field the columns read, so a day's payload and an audition's `PuzzleEntry` list both render. */
function printWords(answers: Listable[], bonusWords: Listable[]): void {
  console.log("");
  console.log(`  Answers (${answers.length})`);
  printColumns(answers);
  if (bonusWords.length > 0) {
    console.log("");
    console.log(`  Bonus Words (${bonusWords.length})`);
    printColumns(bonusWords);
  }
  console.log("");
}

/** Terminal width, when the terminal will say. Eighty is the safe floor. */
const TERMINAL_WIDTH = process.stdout.columns ?? 80;
const INDENT = "    ";
const GUTTER = 2;

/** Across the row, so the eye can run the list against an alphabetical one and see the gap. */
function printColumns(entries: Listable[]): void {
  const words = entries.map((e) => e.word).sort((a, b) => a.localeCompare(b));
  if (words.length === 0) {
    console.log(`${INDENT}(none)`);
    return;
  }
  const width = Math.max(...words.map((w) => w.length)) + GUTTER;
  const perRow = Math.max(1, Math.floor((TERMINAL_WIDTH - INDENT.length) / width));
  for (let i = 0; i < words.length; i += perRow) {
    const row = words.slice(i, i + perRow).map((w) => w.padEnd(width));
    console.log(INDENT + row.join("").trimEnd());
  }
}

/**
 * An unpinnable Seed reaches players as a silent Free Play, so on a terminal it
 * goes to stderr with a non-zero exit rather than a line in the scroll.
 */
function failDisagreement(readout: UnpinnableDayReadout): never {
  fail(
    `SCHEDULE / INDEX DISAGREEMENT on ${readout.date} (${readout.weekday}).\n` +
      `  Seed Word "${readout.seed}" cannot be pinned to ${readout.scheduledRhymeKey} ` +
      `in the built index.\n` +
      `  ${readout.detail}\n` +
      `  A player asking for this date would be handed Free Play instead, silently.\n` +
      `  Fix the schedule entry or rebuild the index (npm run build:index).`,
  );
}
