/**
 * Rebuilds the Rhyme Index for Submit by running `npm run build:index` in a
 * child process: the script builds at module scope, so it cannot be called
 * twice in-process, and a throwing build takes down the child, not the dev server.
 *
 * `shell: true` is what finds `npm`'s `.cmd` shim on Windows, so the child held
 * here is the shell, and an abandoned build must be ended with `killTree`.
 * `spawn` and `kill` are separate deps, because `killTree` fires a real
 * `taskkill` that a test's fabricated child would aim at a fabricated pid.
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
  /** The loaded index this rebuild invalidates. */
  cache: IndexCache;
  spawn: typeof spawn;
  /** How an abandoned build is ended. `killTree`, in the dev server. */
  kill: (child: ChildProcess) => void;
  /** How long the build gets. `REBUILD_TIMEOUT_MS`, in the dev server. */
  timeoutMs: number;
}

/**
 * Not a guess at the duration: the answer to a build that will never finish.
 * The kill races the artifact write, so after a timeout the artifact may be
 * old, new or partial, which is why the loaded index is dropped on this path too.
 */
const REBUILD_TIMEOUT_MS = 5 * 60_000;

/**
 * Never throws: a failed build is reported beside the words that were written,
 * with the build's own output. The cache is forgotten on every outcome, because
 * even a failed or timed-out build may already have written and swept the
 * content-addressed artifact.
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
        // Not `child.kill()`: that ends only the shell, and the build under it
        // would go on writing the artifact after this reported it abandoned.
        deps.kill(child);
        done({
          ok: false,
          error: `npm run build:index did not finish within ${deps.timeoutMs / 60_000} minutes.`,
        });
      }, deps.timeoutMs);

      // Both streams, because a build failure announces itself on stderr and the
      // line that says which input broke is often the last thing on stdout.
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

/** Through `web/dev/builtIndex.ts`'s named exports, so the dev server has one parsed index and one way to reach it. */
const devServerCache: IndexCache = {
  index: builtIndex,
  knownnessThreshold: builtKnownnessThreshold,
  forget: forgetBuiltIndex,
};

/** {@link makeRebuild} as the dev server runs it. See the module comment. */
export const rebuildIndex = makeRebuild({
  cache: devServerCache,
  spawn,
  kill: killTree,
  timeoutMs: REBUILD_TIMEOUT_MS,
});

/** The last twenty lines, where a build failure says what it was; bounded because it reaches a browser. */
function tail(output: string): string {
  return output.split(/\r?\n/).slice(-20).join("\n").trim();
}
