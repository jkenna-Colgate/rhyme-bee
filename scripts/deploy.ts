/** An index rebuild takes about half a minute, the figure ADR-0016 points here for. No flag skips it: see `docs/deploy.md`. */

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { indexStaleness } from "./shared/indexArtifact.ts";
import { repoRoot } from "./shared/repoRoot.ts";

const staleness = indexStaleness(repoRoot);
if (staleness.stale) {
  console.log(`Rebuilding the Rhyme Index: ${explain(staleness.reason, staleness.input)}.`);
  run("npm run build:index");
} else {
  console.log("Skipping the Rhyme Index rebuild: no Index input has changed since it was built.");
}

run("npm run --prefix web build");
run("npm run --prefix web deploy");

function explain(reason: string | null, input: string | undefined): string {
  const name = input === undefined ? "" : ` (${resolve(input).slice(repoRoot.length + 1)})`;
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
