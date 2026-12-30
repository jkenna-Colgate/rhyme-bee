/**
 * Copies the built Rhyme Index into the deploy by a named allow-list, never the
 * whole of `dist-data/`, which also holds reports and probe scripts: a deny-list
 * would quietly publish the next one written there. The manifest ships beside
 * the artifact as the upgrade path to a split deploy (ADR-0013). Build-only.
 */

import { copyFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";
import { MANIFEST_FILENAME, readIndexManifest } from "../../scripts/shared/indexArtifact.ts";

/** Empty when no index has been built; the production build refuses before that. */
export function publishedIndexFiles(distDataDir: string): string[] {
  const manifest = readIndexManifest(distDataDir);
  return manifest === null ? [] : [manifest.index, MANIFEST_FILENAME];
}

export function indexAssetPlugin(distDataDir: string): Plugin {
  return {
    name: "rhyme-bee-index-asset",
    apply: "build",
    // `writeBundle`: the 15 MB artifact is copied on disk rather than read into rollup.
    writeBundle(options) {
      const outDir = options.dir;
      if (outDir === undefined) return;
      for (const name of publishedIndexFiles(distDataDir)) {
        copyFileSync(resolve(distDataDir, name), resolve(outDir, name));
      }
    },
  };
}
