/**
 * Asks git which written files carry uncommitted changes. The tool reads git
 * and never writes it: `--no-optional-locks` keeps `status` off the index lock,
 * so it cannot race a `git add` in another window. The argv is fixed apart from
 * `WRITTEN_FILES`, and git is spawned without a shell.
 */

import { spawn } from "node:child_process";
import { killTree } from "../../scripts/shared/killTree.ts";

/** Not a guess at the duration: it makes sure a hung `git` ends, since this runs on every status read. */
const GIT_TIMEOUT_MS = 5_000;

/**
 * `null` when git could not be asked. It never relays what git said, because
 * git's errors quote absolute paths and the PATH lookup. `--ignored=matching`
 * so that a written file inside an ignored directory is reported as ignored.
 */
export function uncommittedPorcelain(
  root: string,
  paths: readonly string[],
): Promise<string | null> {
  return new Promise((settle) => {
    const child = spawn(
      "git",
      ["--no-optional-locks", "status", "--porcelain", "--ignored=matching", "--", ...paths],
      { cwd: root },
    );

    let output = "";
    let settled = false;
    const done = (result: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      settle(result);
    };

    const timer = setTimeout(() => {
      killTree(child);
      done(null);
    }, GIT_TIMEOUT_MS);

    // Without `setEncoding`, a multi-byte character split across two chunks decodes wrong.
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => (output += chunk));
    // Drained so a full pipe cannot stall a working `git` into the timeout.
    child.stderr.on("data", () => {});
    child.on("error", () => done(null));
    child.on("close", (code) => done(code === 0 ? output : null));
  });
}
