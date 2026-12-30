import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { addDays } from "../../src/schedule.ts";
import {
  parseSessionRecord,
  SESSION_RECORD_KEY_PREFIX,
  type SessionRecord,
} from "../../src/sessionRecord.ts";

/** Gitignored, and must stay so: Session Records are never committed (ADR-0019). */
export const SESSION_RECORDS_DIR = join("data", "session-records");

const KEY_SHAPE = new RegExp(
  `^${SESSION_RECORD_KEY_PREFIX}(\\d{4}-\\d{2}-\\d{2})/([0-9a-f]{32})\\.json$`,
);

function parseKey(key: string): { date: string; id: string } | null {
  const match = KEY_SHAPE.exec(key);
  return match === null ? null : { date: match[1]!, id: match[2]! };
}

/**
 * A pulled record is fetched again while its date may still be in play: `today` and the day before cover every time
 * zone. Keys of any other shape are passed over, so a stray object cannot steer a write outside the directory.
 */
export function keysToFetch(
  keys: readonly string[],
  held: ReadonlySet<string>,
  today: string,
): string[] {
  const stillInPlay = addDays(today, -1);
  return keys.filter((key) => {
    const parsed = parseKey(key);
    if (parsed === null) return false;
    return !held.has(key) || parsed.date >= stillInPlay;
  });
}

export function recordFilePath(dir: string, key: string): string {
  const parsed = parseKey(key);
  if (parsed === null) throw new Error(`Not a Session Record key: ${key}`);
  return resolve(dir, parsed.date, `${parsed.id}.json`);
}

export function writePulledRecord(dir: string, key: string, body: string): void {
  const path = recordFilePath(dir, key);
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, body, "utf8");
}

export function pulledKeys(dir: string): Set<string> {
  const keys = new Set<string>();
  for (const { date, file } of recordFiles(dir)) {
    keys.add(`${SESSION_RECORD_KEY_PREFIX}${date}/${file}`);
  }
  return keys;
}

function recordFiles(dir: string): { date: string; file: string }[] {
  if (!existsSync(dir)) return [];
  const files: { date: string; file: string }[] = [];
  for (const date of readdirSync(dir).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    for (const file of readdirSync(join(dir, date)).sort()) {
      if (file.endsWith(".json")) files.push({ date, file });
    }
  }
  return files;
}

export interface PulledRecords {
  records: SessionRecord[];
  unreadable: string[];
}

export function readPulledRecords(dir: string): PulledRecords {
  const records: SessionRecord[] = [];
  const unreadable: string[] = [];
  for (const { date, file } of recordFiles(dir)) {
    const path = join(dir, date, file);
    const record = parseSessionRecord(readFileSync(path, "utf8"));
    if (record === null) unreadable.push(path);
    else records.push(record);
  }
  return { records, unreadable };
}
