import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";
import {
  MANIFEST_FILENAME,
  UNBUILT_ARTIFACT_FILENAME,
  readIndexManifest,
} from "../scripts/shared/indexArtifact.ts";
import { openDataFiles } from "../scripts/shared/dataFiles.ts";
import { repoRoot } from "../scripts/shared/repoRoot.ts";
import { deployHeadersPlugin } from "./bundle/deployHeadersPlugin.ts";
import { frontPagePlugin } from "./bundle/frontPagePlugin.ts";
import { indexAssetPlugin } from "./bundle/indexAssetPlugin.ts";
import { fontLicencePlugin } from "./bundle/servedFonts.ts";
import { shareAssetPlugin } from "./bundle/shareAssetPlugin.ts";
import { editorAddPlugin } from "./dev/editorAddPlugin.ts";
import { editorCandidatesPlugin } from "./dev/editorCandidatesPlugin.ts";
import { editorCorrectionPlugin } from "./dev/editorCorrectionPlugin.ts";
import { editorDayPlugin } from "./dev/editorDayPlugin.ts";
import { editorDeclinePlugin } from "./dev/editorDeclinePlugin.ts";
import { editorDemotionPlugin } from "./dev/editorDemotionPlugin.ts";
import { editorEvidencePlugin } from "./dev/editorEvidencePlugin.ts";
import { editorStatusPlugin } from "./dev/editorStatusPlugin.ts";
import { editorTierPlugin } from "./dev/editorTierPlugin.ts";
import { feedbackPlugin } from "./dev/feedbackPlugin.ts";
import { supplementPlugin } from "./dev/supplementPlugin.ts";

const rootDir = dirname(fileURLToPath(import.meta.url));
const distDataDir = resolve(repoRoot, "dist-data");
const data = openDataFiles(resolve(repoRoot, "data"));

/**
 * Where this build is served from, for the absolute URLs a link card needs.
 * It lives here, as a fact about the deployment, rather than in a module the
 * bundle imports. `SHARE_ORIGIN` overrides it, and an override that is not an
 * absolute http(s) URL stops the build, since it would yield relative
 * `og:image` URLs with no symptom.
 */
const DEPLOY_ORIGIN = "https://bramble-bee.kenna-dev.workers.dev";
const shareOrigin = resolveShareOrigin(process.env.SHARE_ORIGIN);

function resolveShareOrigin(override: string | undefined): string {
  if (override === undefined || override === "") return DEPLOY_ORIGIN;
  if (!/^https?:\/\/[^/]+/.test(override)) {
    throw new Error(
      `SHARE_ORIGIN must be an absolute http(s) URL, and is ${JSON.stringify(override)}. ` +
        "A share page's Open Graph tags need a hostname a scraper can fetch.",
    );
  }
  return override;
}

/**
 * The engine's TypeScript in `../src` is read directly, with no engine build
 * step. The index artifact's content-addressed name is baked into the bundle
 * from the manifest, so there is no runtime manifest fetch blocking the index
 * download; ADR-0013 records that fetch as the upgrade path to a split deploy.
 */
export default defineConfig(({ command }) => {
  const manifest = readIndexManifest(distDataDir);

  // A production build with no index would ship a bundle that can never load
  // one, so it fails here rather than in a player's browser. `npm run dev`
  // carries on: a dev server that refuses to start is a worse answer than the
  // shell's existing index-load error state, which says what is wrong.
  if (manifest === null && command === "build") {
    throw new Error(
      `No ${MANIFEST_FILENAME} in ${distDataDir}. ` +
        "Run `npm run build:index` from the repo root before building the shell.",
    );
  }

  return {
    root: rootDir,
    // `feedbackPlugin`, `supplementPlugin` and every `editor*` plugin are
    // dev-only (`apply: "serve"`); the others after `react()` are build-only.
    // Pictures are made at build time, so the rasteriser is a devDependency and
    // no request renders anything.
    plugins: [
      react(),
      deployHeadersPlugin(),
      fontLicencePlugin(),
      frontPagePlugin(shareOrigin),
      indexAssetPlugin(distDataDir),
      shareAssetPlugin(shareOrigin),
      editorDayPlugin(data),
      editorStatusPlugin(),
      editorCandidatesPlugin(data),
      editorTierPlugin(data),
      editorDemotionPlugin(data),
      editorDeclinePlugin(data),
      editorEvidencePlugin(data),
      editorCorrectionPlugin(data),
      editorAddPlugin(data),
      feedbackPlugin(),
      supplementPlugin(data),
    ],
    build: {
      /**
       * Named rather than defaulted, so `editor.html` (which reads and writes
       * `data/`) is excluded by a list and not by nobody happening to reference it.
       */
      rollupOptions: { input: resolve(rootDir, "index.html") },
    },
    // A build ships only the files `indexAssetPlugin` names from `dist-data`.
    publicDir: command === "build" ? false : distDataDir,
    define: {
      __INDEX_ARTIFACT__: JSON.stringify(manifest?.index ?? UNBUILT_ARTIFACT_FILENAME),
      // The same manifest's hash, which a Session Record for today carries
      // (ADR-0019). Only a production build sends one, and that build refuses
      // to run without a manifest above, so the empty fallback never ships.
      __INDEX_HASH__: JSON.stringify(manifest?.hash ?? ""),
      // A dev server has written no `/share/` pages, so its links point at the deploy's.
      __SHARE_ORIGIN__: JSON.stringify(shareOrigin),
    },
    server: {
      fs: {
        // The engine source lives above web/, so allow serving from the repo root.
        allow: [searchForWorkspaceRoot(rootDir)],
      },
    },
  };
});
