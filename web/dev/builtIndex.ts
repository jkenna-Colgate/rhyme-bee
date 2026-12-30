/**
 * Shared by every editor route: a plugin holding its own copy would escape `forget()` and serve the
 * superseded index after a rebuild. Loaded on first use, so `npm run dev` still starts with no
 * index built. It parses the artifact itself because `loadRhymeIndex` discards the config.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { deserialise, type SerialisedIndex } from "../../src/serialise.ts";
import { indexArtifactPath } from "../../scripts/shared/indexArtifact.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";

interface Built {
  index: RhymeIndex;
  knownnessThreshold: number;
}

export interface IndexCache {
  /** Cached: a read takes about half a second. */
  index(): RhymeIndex;

  knownnessThreshold(): number;

  /**
   * `rebuildIndex` must call it: otherwise the re-read gets the superseded index, whose figures
   * look plausible and are wrong.
   */
  forget(): void;
}

export function makeIndexCache(distDataDir: string): IndexCache {
  let built: Built | undefined;

  // Resolved on every load, because a rebuild renames the artifact and sweeps the old one.
  const load = (): Built => {
    const path = indexArtifactPath(distDataDir);
    const artifact = JSON.parse(readFileSync(path, "utf8")) as SerialisedIndex;
    return { index: deserialise(artifact), knownnessThreshold: artifact.config.knownnessThreshold };
  };

  return {
    index: () => (built ??= load()).index,
    knownnessThreshold: () => (built ??= load()).knownnessThreshold,
    forget: () => {
      built = undefined;
    },
  };
}

const defaultCache = makeIndexCache(resolve(repoRoot, "dist-data"));

export function builtIndex(): RhymeIndex {
  return defaultCache.index();
}

export function builtKnownnessThreshold(): number {
  return defaultCache.knownnessThreshold();
}

export function forgetBuiltIndex(): void {
  defaultCache.forget();
}
