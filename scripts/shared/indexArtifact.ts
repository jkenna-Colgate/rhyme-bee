/**
 * The built index is an immutable, content-addressed artifact, `index-<hash>.json`,
 * so the deploy can cache it forever and still reach every browser on the next
 * deploy, and a player's judge can be named exactly (ADR-0013). This module is
 * the one place that knows the naming shape.
 *
 * `index.manifest.json` is generated and unused at runtime: the web build bakes
 * the filename in. It is the upgrade path to a split deploy; do not delete it,
 * and do not wire a runtime fetch to it.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDataFiles } from "./dataFiles.ts";

/** Names the current artifact. Written by the build, read only at build time. */
export const MANIFEST_FILENAME = "index.manifest.json";

/**
 * Not `index-manifest.json`: the deploy's immutable cache rule is the glob
 * `/index-*.json`, and the manifest is the one mutable file of the set.
 */
const ARTIFACT_PATTERN = /^index-[0-9a-f]+\.json$/;

/**
 * The pre-hash name. Older builds left one behind, outside the sweep's pattern:
 * a stale second judge that would be found and believed, so the build clears it.
 */
const LEGACY_ARTIFACT_FILENAME = "index.json";

/** 64 bits of SHA-256. Collisions are not the threat model; typos are. */
const HASH_LENGTH = 16;

/**
 * Asked for when no index has been built. Nothing serves it, so the shell's
 * error state shows in development; a production build refuses instead.
 */
export const UNBUILT_ARTIFACT_FILENAME = "index-not-built.json";

export interface IndexManifest {
  /** Filename of the current artifact, relative to the artifact directory. */
  index: string;
  /** The content hash the filename carries, on its own, for reporting. */
  hash: string;
}

/** The content-addressed name the given serialised index would be written as. */
export function artifactName(contents: string): IndexManifest {
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, HASH_LENGTH);
  return { index: `index-${hash}.json`, hash };
}

/**
 * Writes the artifact and manifest, then drops earlier builds, the legacy
 * `index.json` included. Not tidiness: this is where the scripts and the dev
 * server look for the index, and a stale copy gets believed by mistake.
 */
export function writeIndexArtifact(outDir: string, contents: string): IndexManifest {
  const manifest = artifactName(contents);
  writeFileSync(resolve(outDir, manifest.index), contents);

  for (const name of readdirSync(outDir)) {
    const superseded = ARTIFACT_PATTERN.test(name) && name !== manifest.index;
    if (superseded || name === LEGACY_ARTIFACT_FILENAME) rmSync(resolve(outDir, name));
  }

  writeFileSync(resolve(outDir, MANIFEST_FILENAME), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** The current manifest, or `null` if no index has been built into `outDir`. */
export function readIndexManifest(outDir: string): IndexManifest | null {
  const manifestPath = resolve(outDir, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as IndexManifest;
  return existsSync(resolve(outDir, manifest.index)) ? manifest : null;
}

/** Throws rather than returning nothing, because every caller's only recourse is the same sentence. */
export function indexArtifactPath(outDir: string): string {
  const manifest = readIndexManifest(outDir);
  if (manifest === null) {
    throw new Error(
      `No built Rhyme Index in ${outDir}. Run \`npm run build:index\` from the repo root.`,
    );
  }
  return resolve(outDir, manifest.index);
}

/** The build, from the repo root. */
export const INDEX_BUILD_SCRIPT = "scripts/index/build-index.ts";

// --- Is the built artifact still current? --------------------------------------

/**
 * With `rulingInputs`, every file `build-index.ts` reads; a forgotten one is a
 * fix that silently never ships, and a test checks the list against the script.
 *
 * `data/schedule.json` is absent on purpose: only the web bundle reads it, so a
 * Seed Word swap needs no index rebuild. `sources.sha256` is here because a
 * re-pin touches no source file, and without it the deploy would ship an index
 * built from the old bytes. `words.txt` and `names.txt` are gitignored and may be
 * absent on a fresh clone, which counts as stale.
 */
const SOURCE_INPUTS = [
  "sources.json",
  "sources.sha256",
  "cmudict.dict",
  "words.txt",
  "names.txt",
  "prevalence.csv",
];

/** The files rulings are added to, less those the build never reads: a Decline, say, changes no verdict. */
function rulingInputs(root: string): string[] {
  const data = openDataFiles(resolve(root, "data"));
  return [
    data.demotions, data.supplement, data.tierOverrides, data.tierMoves, data.unconfirmedRhymes, data.normalisationExceptions,
  ].map((file) => file.path);
}

/**
 * Absent is a legitimate no-op for these (ADR-0015), the same as empty, so they
 * are exempt from missing-is-stale; otherwise a project with no overrides would
 * rebuild on every deploy. A newer mtime still makes the index stale.
 */
function optionalInputs(root: string): ReadonlySet<string> {
  const data = openDataFiles(resolve(root, "data"));
  return new Set([data.tierOverrides.path, data.tierMoves.path]);
}

/** The inputs the build cannot do without that are not there. */
export function missingInputs(root: string): string[] {
  const optional = optionalInputs(root);
  return indexInputs(root).filter((input) => !optional.has(input) && !existsSync(input));
}

/**
 * The build's own code is an input too: an edit to a Normalisation rule is no
 * data change, and would otherwise ship a stale judge silently. All of `src/`
 * rather than the import graph, because over-reaching costs a rebuild and
 * under-reaching reaches players. The rest of `scripts/` cannot change a verdict.
 */
const CODE_INPUTS = [INDEX_BUILD_SCRIPT, "scripts/shared/indexArtifact.ts", "scripts/shared/dataFiles.ts"];
const CODE_INPUT_DIR = "src";
const CODE_INPUT_PATTERN = /\.ts$/;
const CODE_INPUT_SKIP = /^(__tests__|__fixtures__)$/;

/** Absolute paths of every input the built index depends on, present or not. */
export function indexInputs(root: string): string[] {
  return [
    ...SOURCE_INPUTS.map((name) => resolve(root, "data", name)),
    ...rulingInputs(root),
    ...CODE_INPUTS.map((name) => resolve(root, name)),
    ...typeScriptFiles(resolve(root, CODE_INPUT_DIR)),
  ];
}

function typeScriptFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!CODE_INPUT_SKIP.test(entry.name)) found.push(...typeScriptFiles(resolve(dir, entry.name)));
    } else if (CODE_INPUT_PATTERN.test(entry.name)) {
      found.push(resolve(dir, entry.name));
    }
  }
  return found;
}

export interface IndexStaleness {
  stale: boolean;
  /** Null only when the artifact is current. */
  reason: "no-artifact" | "missing-input" | "input-newer" | null;
  /** The input that settled it, absolute, when an input did. */
  input?: string;
}

/**
 * Whether any input is newer than the artifact, or missing, or there is no
 * artifact. The errors are not symmetric: a wasted rebuild costs time, and a
 * stale judge is silent and reaches players, so anything unclear rebuilds.
 */
export function indexStaleness(root: string, outDir = resolve(root, "dist-data")): IndexStaleness {
  const manifest = readIndexManifest(outDir);
  if (manifest === null) return { stale: true, reason: "no-artifact" };
  const builtAt = statSync(resolve(outDir, manifest.index)).mtimeMs;

  const optional = optionalInputs(root);
  for (const input of indexInputs(root)) {
    if (!existsSync(input)) {
      // An optional input's absence is a legitimate state, not an unclear one.
      if (optional.has(input)) continue;
      return { stale: true, reason: "missing-input", input };
    }
    // `>=`: a same-millisecond tie is unresolvable, so it breaks toward rebuilding.
    if (statSync(input).mtimeMs >= builtAt) return { stale: true, reason: "input-newer", input };
  }
  return { stale: false, reason: null };
}
