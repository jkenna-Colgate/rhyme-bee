/**
 * The built Rhyme Index, shared by every editor route: a plugin holding its own
 * copy would escape `forget()` and serve the superseded index after a rebuild.
 * Loaded on first use, never at plugin construction, so `npm run dev` still
 * starts with no index built. It parses the artifact itself because
 * `loadRhymeIndex` discards the config, and the Tier picker needs its threshold.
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
  /** About half a second to read, and a sitting asks for many days. */
  index(): RhymeIndex;

  /** The artifact's own threshold, so the picker re-tiers against the index on screen. */
  knownnessThreshold(): number;

  /**
   * Drop the loaded copy. `rebuildIndex` must call it: otherwise the re-read gets
   * the superseded index, whose figures look plausible and are wrong.
   */
  forget(): void;
}

export function makeIndexCache(distDataDir: string): IndexCache {
  let built: Built | undefined;

  // Resolved on every load: a rebuild renames the content-addressed artifact and
  // sweeps the old one.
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
