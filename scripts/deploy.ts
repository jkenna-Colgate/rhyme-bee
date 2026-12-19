/**
 * The deploy: rebuild the Rhyme Index if it is stale, build the web bundle, upload.
 *
 *   npm run deploy
 *
 * One command and no fast-path flag: the editor should not have to judge, at
 * night, which kind of change they made. `indexStaleness` decides and errs toward
 * rebuilding, so the worst case is a wasted half-minute, not a stale judge.
 */

import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { indexStaleness } from "./indexArtifact.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const staleness = indexStaleness(root);
if (staleness.stale) {
  console.log(`Rebuilding the Rhyme Index: ${explain(staleness.reason, staleness.input)}.`);
  run("npm run build:index");
} else {
  console.log("Skipping the Rhyme Index rebuild: no Index input has changed since it was built.");
}

run("npm run --prefix web build");
run("npm run --prefix web deploy");

/** Why the rebuild is happening, so a half-minute wait is never a mystery. */
function explain(reason: string | null, input: string | undefined): string {
  const name = input === undefined ? "" : ` (${resolve(input).slice(root.length + 1)})`;
  switch (reason) {
    case "no-artifact":
      return "no index has been built here yet";
    case "missing-input":
      return `an input is missing${name}`;
    default:
      return `an input is newer than the artifact${name}`;
  }
}

function run(command: string): void {
  const { status } = spawnSync(command, { shell: true, stdio: "inherit" });
  if (status !== 0) {
    console.error(`Deploy stopped: \`${command}\` exited ${status ?? "on a signal"}.`);
    process.exit(status ?? 1);
  }
}
