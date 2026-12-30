/**
 * The committed pronunciation supplement, the permanent override layer (ADR-0009):
 * the upstream sources are regenerated each build, so a hand edit there is lost.
 * One CSV row a word, holding every reading it has. The file's format lives here
 * and nowhere else.
 */

import { normaliseWord } from "./cmudict.ts";
import { isPhoneme, isStressed, type Pronunciation } from "./phonology.ts";
import { csvField, splitCsvRow } from "./pipeline.ts";
import { isCalendarDate } from "./schedule.ts";

/** Who ruled on a row's readings: the maintainer, or the Judge with nobody reviewing it (ADR-0011). */
export const SUPPLEMENT_WRITERS = ["maintainer", "judge"] as const;
export type SupplementWriter = (typeof SUPPLEMENT_WRITERS)[number];

/** One row: every reading the word has from then on, whatever older rows and the sources say. */
export interface SupplementRow {
  word: string;
  readings: Pronunciation[];
  /** The calendar date it was written, `YYYY-MM-DD`. */
  date: string;
  by: SupplementWriter;
  /** A short reason with its issue number. May be empty. */
  note: string;
}

export const SUPPLEMENT_HEADER = "word,readings,date,by,note";

const COLUMNS = SUPPLEMENT_HEADER.split(",").length;
const READING_SEPARATOR = "|";
const WORD = /^[a-z]+$/;

/** A row the file does not take. Read, it stops the build; asked for, it is not written. */
export class SupplementRowError extends Error {}

/** One newline-terminated line. The note is flattened, because the file is read a line at a time. Throws for a row `parseSupplement` would refuse. */
export function serialiseSupplementRow({ word, readings, date, by, note }: SupplementRow): string {
  const cell = readings.map((reading) => reading.join(" ")).join(` ${READING_SEPARATOR} `);
  const line = [word, cell, date, by, note.replace(/\r?\n/g, " ")].map(csvField).join(",");
  parseRow(line);
  return `${line}\n`;
}

/**
 * Every row in file order. A row that does not read throws: dropping it would
 * leave the word with the reading the row exists to correct.
 */
export function parseSupplement(text: string): SupplementRow[] {
  const rows: SupplementRow[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line === SUPPLEMENT_HEADER) continue;
    rows.push(parseRow(line));
  }
  return rows;
}

function parseRow(line: string): SupplementRow {
  const refuse = (why: string): never => {
    throw new SupplementRowError(`Supplement row "${line}": ${why}`);
  };
  const fields = splitCsvRow(line);
  if (fields.length !== COLUMNS) refuse(`expected ${COLUMNS} columns (${SUPPLEMENT_HEADER}), found ${fields.length}.`);
  const [surface, cell, date, by, note] = fields.map((field) => field.trim()) as [string, string, string, string, string];

  const word = normaliseWord(surface);
  if (!WORD.test(word)) refuse(`"${surface}" is not a word, in letters alone.`);
  const readings = cell.split(READING_SEPARATOR).map((reading) => reading.trim().split(/\s+/));
  for (const phoneme of readings.flat()) {
    if (!isPhoneme(phoneme)) refuse(`a reading holds "${phoneme}", which is not an ARPAbet phoneme.`);
  }
  const unstressed = readings.find((reading) => !reading.some(isStressed));
  if (unstressed) refuse(`the reading "${unstressed.join(" ")}" has no stressed vowel, so it has no Rhyme Key.`);
  if (!isCalendarDate(date)) refuse(`"${date}" is not a calendar date, YYYY-MM-DD.`);
  if (!isWriter(by)) return refuse(`"${by}" is not a writer. Expected one of ${SUPPLEMENT_WRITERS.join(", ")}.`);

  return { word, readings, date, by, note };
}

function isWriter(value: string): value is SupplementWriter {
  return (SUPPLEMENT_WRITERS as readonly string[]).includes(value);
}

/** Each word's readings from its newest row, which is the last one in the file. */
export function supplementReadings(text: string): Map<string, Pronunciation[]> {
  return new Map(parseSupplement(text).map(({ word, readings }) => [word, readings]));
}

export interface SupplementTarget {
  /** Surface form -> its pronunciations (mutated in place). */
  pronunciations: Map<string, Pronunciation[]>;
  /** The wordhood gate (mutated in place); added words are granted wordhood. */
  words: Set<string>;
  /** Proper nouns, read only; the supplement never overrides name-hood. */
  names: ReadonlySet<string>;
}

/**
 * Each word's readings replace every upstream one and grant wordhood, unless the
 * word is a name: the supplement never launders a name into a word. It carries no
 * prevalence, so a supplemented word with no row in the norms is a Bonus Word.
 */
export function applySupplement(text: string, target: SupplementTarget): void {
  for (const [word, readings] of supplementReadings(text)) {
    target.pronunciations.set(word, readings);
    if (!target.names.has(word)) target.words.add(word);
  }
}
