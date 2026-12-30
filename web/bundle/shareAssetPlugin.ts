/**
 * Writes one landing page and one badge per Rank at build time, beside the
 * bundle, so one deploy carries the whole version and no request renders anything.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Plugin } from "vite";
import { DEFAULT_SCORING_CONFIG } from "../../src/scoring.ts";
import { renderBadge } from "./badgeRenderer.tsx";
import { pageFonts, type PageFonts } from "./servedFonts.ts";
import { renderSharePage } from "./sharePageRenderer.ts";
import { shareTargets } from "../src/share/shareTargets.ts";

/**
 * The origin has no default: a wrong host gives a card with no badge and no
 * other symptom. A Rank that sets no visible label throws in the renderer.
 */
export function writeShareAssets(outDir: string, origin: string, fonts: PageFonts): void {
  for (const target of shareTargets(DEFAULT_SCORING_CONFIG.rankLadder, origin)) {
    writeAsset(resolve(outDir, target.badgeFile), renderBadge(target.label));
    writeAsset(resolve(outDir, target.pageFile), renderSharePage(target, fonts));
  }
}

function writeAsset(file: string, contents: Buffer | string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, contents);
}

export function shareAssetPlugin(origin: string): Plugin {
  return {
    name: "rhyme-bee-share-assets",
    apply: "build",
    writeBundle(options, bundle) {
      const outDir = options.dir;
      if (outDir === undefined) return;
      writeShareAssets(outDir, origin, pageFonts(bundle));
    },
  };
}
