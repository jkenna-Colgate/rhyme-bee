/**
 * The schedule artifact as the editor routes read it: per request, because the
 * maintainer may edit it while the server runs.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSchedule, type Schedule } from "../src/schedule.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";

export function readSchedule(): Schedule {
  const path = resolve(repoRoot, "data/schedule.json");
  const parsed = parseSchedule(JSON.parse(readFileSync(path, "utf8")));
  if (parsed === null) throw new Error(`${path} is not a readable schedule artifact.`);
  return parsed;
}
