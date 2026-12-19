/**
 * The schedule artifact as the editor routes read it: per request, because the
 * Editor's Pass edits it while the server runs. It throws rather than using
 * `scripts/editorShell.ts`'s `loadSchedule`, whose `process.exit(1)` would take
 * the dev server down with it.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSchedule, type Schedule } from "../src/schedule.ts";
import { repoRoot } from "./repoRoot.ts";

export function readSchedule(): Schedule {
  const path = resolve(repoRoot, "data/schedule.json");
  const parsed = parseSchedule(JSON.parse(readFileSync(path, "utf8")));
  if (parsed === null) throw new Error(`${path} is not a readable schedule artifact.`);
  return parsed;
}
