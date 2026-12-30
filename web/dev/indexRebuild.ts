/**
 * In a child process: the script builds at module scope, so it cannot be called twice in-process,
 * and a throwing build takes down the child, not the dev server. `shell: true` is what finds
 * `npm`'s `.cmd` shim on Windows.
 */

import { spawn, type ChildProcess } from "node:child_process";
import {
  builtIndex,
  builtKnownnessThreshold,
  forgetBuiltIndex,
  type IndexCache,
} from "./builtIndex.ts";
import { killTree } from "../../scripts/shared/killTree.ts";
import type { RebuildResult } from "../../scripts/editor/rebuildResult.ts";

export interface RebuildDeps {
  cache: IndexCache;
  spawn: typeof spawn;
  /**
   * Apart from `spawn`, because `killTree` fires a real `taskkill`, which a test's fabricated child
   * would aim at a fabricated pid.
   */
  kill: (child: ChildProcess) => void;
  timeoutMs: number;
}

/** Not a guess at the duration: the answer to a build that will never finish. */
const REBUILD_TIMEOUT_MS = 5 * 60_000;

/**
 * Never throws: a failed build is reported beside the words that were written. The cache is
 * forgotten on every outcome, because even a failed or timed-out build may have written the new
 * artifact and swept the old one.
 */
export function makeRebuild(deps: RebuildDeps): (root: string) => Promise<RebuildResult> {
  return (root) =>
    new Promise((settle) => {
      const child = deps.spawn("npm", ["run", "build:index"], { cwd: root, shell: true });
      let output = "";
      let settled = false;
      const done = (result: RebuildResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        deps.cache.forget();
        settle(result);
      };

      const timer = setTimeout(() => {
        // Not `child.kill()`: that ends only the shell, and the build under it would go on writing
        // the artifact after this reported it abandoned.
        deps.kill(child);
        done({
          ok: false,
          error: `npm run build:index did not finish within ${deps.timeoutMs / 60_000} minutes.`,
        });
      }, deps.timeoutMs);

      // Both streams, because the line that says which input broke is often the last thing on
      // stdout.
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("error", (cause) => done({ ok: false, error: `${cause.message}` }));
      child.on("close", (code) =>
        done(
          code === 0
            ? { ok: true }
            : { ok: false, error: `npm run build:index exited ${code}.\n${tail(output)}` },
        ),
      );
    });
}

const devServerCache: IndexCache = {
  index: builtIndex,
  knownnessThreshold: builtKnownnessThreshold,
  forget: forgetBuiltIndex,
};

export const rebuildIndex = makeRebuild({
  cache: devServerCache,
  spawn,
  kill: killTree,
  timeoutMs: REBUILD_TIMEOUT_MS,
});

function tail(output: string): string {
  return output.split(/\r?\n/).slice(-20).join("\n").trim();
}
