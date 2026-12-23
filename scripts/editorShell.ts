/** What the two halves of the Editor's Pass share: the repo root, the exit, and the schedule artifact. */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSchedule, type Schedule } from "../src/schedule.ts";

/** The repo root, so every path in the pass is written from one place. */
export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function fail(text: string): never {
  console.error(text);
  process.exit(1);
}

/**
 * What a thrown thing has to say for itself. The dev-server routes import it
 * too; they must not call `loadSchedule`, whose `process.exit(1)` would take the
 * dev server down.
 */
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function loadSchedule(): Schedule {
  const path = resolve(root, "data/schedule.json");
  const parsed = parseSchedule(JSON.parse(readFileSync(path, "utf8")));
  if (parsed === null) fail(`${path} is not a readable schedule artifact.`);
  return parsed;
}
