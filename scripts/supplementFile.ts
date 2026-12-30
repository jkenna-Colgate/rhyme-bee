/**
 * Appends rows to `data/supplement.csv`; `src/supplement.ts` owns the format. An
 * add, a correction and the Judge all write through here. A word's newest row
 * replaces its older ones, so one write puts all of a word's readings in one row.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { WrittenReading } from "../src/judgeLanding.ts";
import {
  serialiseSupplementRow,
  SUPPLEMENT_HEADER,
  supplementReadings,
  type SupplementRow,
} from "../src/supplement.ts";
import { appendCsvRows } from "./shared/csvFile.ts";
import { repoRoot } from "./shared/repoRoot.ts";

export const SUPPLEMENT_PATH = resolve(repoRoot, "data/supplement.csv");

/** Rows naming one word are written as one, holding each reading and each note once. */
export function appendSupplementRows(path: string, rows: readonly SupplementRow[]): void {
  if (rows.length === 0) return;
  appendCsvRows(path, SUPPLEMENT_HEADER, oneRowPerWord(rows).map(serialiseSupplementRow).join(""));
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

/**
 * The Judge adds a reading for one Rhyme Key and never takes one away, so a row
 * written since the index it ruled on was built keeps its readings.
 */
export function appendJudgeReadings(path: string, readings: readonly WrittenReading[], date: string): void {
  const standing = supplementReadings(readFileSync(path, "utf8"));
  appendSupplementRows(path, readings.map(({ word, phonemes, seedWord }) => ({
    word,
    readings: [...(standing.get(word) ?? []), phonemes],
    date,
    by: "judge",
    note: `rhyme for ${seedWord} (#266)`,
  })));
}
