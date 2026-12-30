/**
 * The data files the code writes, read and written in one named folder. The
 * formats are `src/`'s, and one is `scripts/editor/editorDeferred.ts`'s. Rulings
 * are added to all but two: most of those are edited by hand, so adding to one
 * never rewrites what is there. The Schedule and the Batch record are rewritten
 * whole. Only the Appeal queue is uncommitted.
 */

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseBatchRecord, recordBatches, serialiseBatchRecord, type BatchRecord } from "../../src/batch.ts";
import { serialiseDecline } from "../../src/declines.ts";
import { serialiseDemotion } from "../../src/demotions.ts";
import { serialiseRulingRecord, type WrittenReading } from "../../src/judgeLanding.ts";
import { serialiseNormalisationException } from "../../src/normalisationExceptions.ts";
import type { RhymeKey } from "../../src/phonology.ts";
import { parseSchedule, type Schedule } from "../../src/schedule.ts";
import type { ScoringConfig } from "../../src/scoring.ts";
import { parseSupplement, serialiseSupplementRow, SUPPLEMENT_HEADER, supplementReadings, type SupplementRow } from "../../src/supplement.ts";
import { serialiseCandidate } from "../../src/supplementCandidate.ts";
import { serialiseTierMove, TIER_MOVES_HEADER, type TierMove } from "../../src/tierMoves.ts";
import { serialiseTierOverride, TIER_OVERRIDE_HEADER } from "../../src/tierOverride.ts";
import { serialiseUnconfirmedRhyme, withoutUnconfirmed } from "../../src/unconfirmedRhymes.ts";
import { serialiseDeferredReading } from "../editor/editorDeferred.ts";
import { replaceFile } from "./replaceFile.ts";

export type DataFiles = ReturnType<typeof openDataFiles>;

/** A line that will be added to a file. `had` is how often the file held it before, which tells it written from an older one like it. */
export interface HeldLine {
  file: string;
  line: string;
  had: number;
}

/** The files in `folder`, with every line added to one held back for `writeHeld` rather than written. */
export function holdingDataFiles(folder: string): { data: DataFiles; lines: HeldLine[] } {
  const lines: HeldLine[] = [];
  return { data: openDataFiles(folder, lines), lines };
}

export function openDataFiles(folder: string, held?: HeldLine[]) {
  const lineFiles = new Map<string, LineFile>();
  const file = <Entry>(name: string, serialise: (entry: Entry) => string, head = ""): AddedToFile<Entry> => {
    const lineFile = lineFileAt(resolve(folder, name), head);
    const { path, text, addLines } = lineFile;
    lineFiles.set(name, lineFile);
    const hold = (into: HeldLine[], lines: readonly string[]) => {
      const before = text();
      into.push(...lines.map((line) => ({ file: name, line, had: timesIn(before, line) })));
    };
    return {
      path,
      text,
      append(entries) {
        const lines = entries.map(serialise);
        if (held) hold(held, lines);
        else addLines(lines);
      },
    };
  };
  const unconfirmedRhymes = file("unconfirmed-rhymes.txt", serialiseUnconfirmedRhyme);

  return {
    folder,
    supplement: supplementIn(file("supplement.csv", serialiseSupplementRow, `${SUPPLEMENT_HEADER}\n`)),
    declines: file("declines.txt", serialiseDecline),
    demotions: file("demotions.txt", serialiseDemotion),
    tierOverrides: file("tier-overrides.csv", serialiseTierOverride, `${TIER_OVERRIDE_HEADER}\n`),
    tierMoves: file("tier-moves.csv", (move: DatedTierMove) => serialiseTierMove(move, move.moved), TIER_MOVES_HEAD),
    normalisationExceptions: file("normalisation-exceptions.txt", serialiseNormalisationException),
    unconfirmedRhymes: {
      ...unconfirmedRhymes,
      /** Takes a word's lines on one key off the list, and says whether there were any. */
      remove(word: string, rhymeKey: RhymeKey): boolean {
        const listed = withoutUnconfirmed(unconfirmedRhymes.text(), word, rhymeKey);
        if (listed.removed > 0) writeFileSync(unconfirmedRhymes.path, listed.text);
        return listed.removed > 0;
      },
    },
    judgeRulings: file("judge-rulings.jsonl", serialiseRulingRecord),
    deferredReadings: file("deferred-readings.jsonl", serialiseDeferredReading),
    appeals: file("supplement-candidates.jsonl", serialiseCandidate),
    schedule: scheduleAt(resolve(folder, "schedule.json")),
    batches: batchRecordAt(resolve(folder, "batches.json")),
    /** Writes each held line that its file has not gained since, so repeating it after a stop adds nothing twice. */
    writeHeld(lines: readonly HeldLine[]): void {
      for (const name of new Set(lines.map((h) => h.file))) {
        const { text, addLines } = lineFiles.get(name)!;
        const now = text();
        const missing = lines.filter((h) => h.file === name && timesIn(now, h.line) <= h.had).map((h) => h.line);
        addLines(name === "supplement.csv" ? missing.map((line) => keepingJudgeRow(line, now)) : missing);
      }
    },
  };
}

const timesIn = (text: string, line: string): number =>
  text.split(/\r?\n/).filter((there) => there === line.trimEnd()).length;

/** The Judge's row for a word, with any readings the word has been given by hand since the row was held. */
function keepingJudgeRow(line: string, text: string): string {
  const row = parseSupplement(line)[0]!;
  if (row.by !== "judge") return line;
  const readings = [...(supplementReadings(text).get(row.word) ?? []), ...row.readings];
  return serialiseSupplementRow({ ...row, readings: distinct(readings, (reading) => reading.join(" ")) });
}

/** A Tier move and when the run that made it happened. */
export type DatedTierMove = TierMove & { moved: string };

interface AddedToFile<Entry> {
  path: string;
  /** Empty when there is no file: none yet, not an error. */
  text: () => string;
  append: (entries: readonly Entry[]) => void;
}

interface LineFile extends Pick<AddedToFile<never>, "path" | "text"> {
  addLines: (lines: readonly string[]) => void;
}

/** An empty or absent file is started with `head`. */
function lineFileAt(path: string, head: string): LineFile {
  const text = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    path,
    text,
    addLines(lines) {
      if (lines.length === 0) return;
      const existing = text();
      if (existing.trim() === "") writeFileSync(path, head + lines.join(""));
      // A hand edit can lose the last newline, and two fused lines read as one wrong ruling or stop the build.
      else appendFileSync(path, (existing.endsWith("\n") ? "" : "\n") + lines.join(""));
    },
  };
}

function supplementIn(file: AddedToFile<SupplementRow>) {
  /** Throws when there is no file: an index built without the supplement is wrong for two thousand words. */
  const text = () => readFileSync(file.path, "utf8");
  /** Rows naming one word are written as one, because a word's newest row replaces its older ones. */
  const append = (rows: readonly SupplementRow[]) => file.append(oneRowPerWord(rows));
  return {
    path: file.path,
    text,
    append,
    /**
     * The Judge adds a reading for one Rhyme Key and never takes one away, so a row
     * written since the index it ruled on was built keeps its readings.
     */
    appendJudgeReadings(readings: readonly WrittenReading[], date: string): void {
      const standing = supplementReadings(text());
      append(readings.map(({ word, phonemes, seedWord }) => ({
        word,
        readings: [...(standing.get(word) ?? []), phonemes],
        date,
        by: "judge",
        note: `rhyme for ${seedWord} (#266)`,
      })));
    },
  };
}

/** `schedule.json` as a deal writes it: the Schedule, and fields no reader but a person needs. */
type DealtSchedule = Schedule & { scoring: ScoringConfig } & Record<string, unknown>;

function scheduleAt(path: string) {
  const fields = () => JSON.parse(readFileSync(path, "utf8")) as DealtSchedule;
  const write = (file: DealtSchedule) => writeFileSync(path, `${JSON.stringify(file, null, 2)}\n`);
  return {
    path,
    exists: () => existsSync(path),
    /** Throws when there is no file, or it does not read as a Schedule. */
    read(): Schedule {
      const schedule = parseSchedule(fields());
      if (schedule === null) throw new Error(`${path} is not a readable schedule artifact.`);
      return schedule;
    },
    /** The scoring the Schedule was dealt under. */
    scoring: (): ScoringConfig => fields().scoring,
    /** Every field not named in `changes` stays as the file has it now, known here or not. */
    rewrite: (changes: Partial<Schedule>) => write({ ...fields(), ...changes }),
    /** Starts the file, or replaces it with nothing carried over. */
    deal: write,
  };
}

function batchRecordAt(path: string) {
  /** A missing file is a record of no Batches. */
  const read = (): BatchRecord => parseBatchRecord(existsSync(path) ? readFileSync(path, "utf8") : null);
  return {
    path,
    read,
    add: (results: Parameters<typeof recordBatches>[1]) => replaceFile(path, serialiseBatchRecord(recordBatches(read(), results))),
  };
}

function oneRowPerWord(rows: readonly SupplementRow[]): SupplementRow[] {
  const byWord = new Map<string, SupplementRow[]>();
  for (const row of rows) byWord.set(row.word, [...(byWord.get(row.word) ?? []), row]);
  return [...byWord.values()].map((same) => ({
    ...same.at(-1)!,
    readings: distinct(same.flatMap((row) => row.readings), (reading) => reading.join(" ")),
    note: distinct(same.map((row) => row.note).filter((note) => note !== ""), (note) => note).join("; "),
  }));
}

function distinct<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [keyOf(item), item])).values()];
}

/** What a new moves file opens with, so the file says what it is. */
const TIER_MOVES_HEAD =
  "# Tier moves from Session Records (#270, ADR-0015 amended). Machine-written by\n" +
  "# `npm run tier:moves`; never hand-edited, and never by the Editor's Pass. Each\n" +
  "# row moves a Bonus Word to Answer: the build reads it over the editor's\n" +
  "# verdicts in data/tier-overrides.csv and under a locked one. Append-only:\n" +
  "# nothing here moves a word back. The columns after the word are the evidence.\n" +
  `${TIER_MOVES_HEADER}\n`;
