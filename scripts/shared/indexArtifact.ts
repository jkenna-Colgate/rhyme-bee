import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { openDataFiles } from "./dataFiles.ts";

/** Written by the build and read only at build time. Do not wire a runtime fetch to it (ADR-0013), and do not delete it. */
export const MANIFEST_FILENAME = "index.manifest.json";

/**
 * Not `index-manifest.json`: the deploy's immutable cache rule is the glob
 * `/index-*.json`, and the manifest is the one mutable file of the set.
 */
const ARTIFACT_PATTERN = /^index-[0-9a-f]+\.json$/;

/** Older builds left this behind, a stale second judge that would be found and believed, so the build clears it. */
const LEGACY_ARTIFACT_FILENAME = "index.json";

/** 64 bits of SHA-256. Collisions are not the threat model; typos are. */
const HASH_LENGTH = 16;

/** Nothing serves this, so the shell's error state shows in development. A production build refuses instead. */
export const UNBUILT_ARTIFACT_FILENAME = "index-not-built.json";

export interface IndexManifest {
  index: string;
  hash: string;
}

export function artifactName(contents: string): IndexManifest {
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, HASH_LENGTH);
  return { index: `index-${hash}.json`, hash };
}

/** Drops earlier builds, because the scripts and the dev server look here and a stale copy gets believed by mistake. */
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

export function readIndexManifest(outDir: string): IndexManifest | null {
  const manifestPath = resolve(outDir, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as IndexManifest;
  return existsSync(resolve(outDir, manifest.index)) ? manifest : null;
}

export function indexArtifactPath(outDir: string): string {
  const manifest = readIndexManifest(outDir);
  if (manifest === null) {
    throw new Error(
      `No built Rhyme Index in ${outDir}. Run \`npm run build:index\` from the repo root.`,
    );
  }
  return resolve(outDir, manifest.index);
}

export const INDEX_BUILD_SCRIPT = "scripts/index/build-index.ts";

/**
 * With `rulingInputs`, every data file the index is made from: a forgotten one is a fix that silently never ships.
 * Not `data/schedule.json`, which never enters the index, so a Seed Word swap needs no rebuild. `sources.sha256` is
 * here because a re-pin touches no source file, and the deploy would ship an index built from the old bytes.
 */
const SOURCE_INPUTS = [
  "sources.json",
  "sources.sha256",
  "cmudict.dict",
  "words.txt",
  "names.txt",
  "prevalence.csv",
];

/** Less those the build never reads: a Decline, say, changes no verdict. */
function rulingInputs(root: string): string[] {
  const data = openDataFiles(resolve(root, "data"));
  return [
    data.demotions, data.supplement, data.tierOverrides, data.tierMoves, data.unconfirmedRhymes, data.normalisationExceptions,
  ].map((file) => file.path);
}

/** Absent is the same as empty for these (ADR-0015), or a project with no overrides would rebuild on every deploy. */
function optionalInputs(root: string): ReadonlySet<string> {
  const data = openDataFiles(resolve(root, "data"));
  return new Set([data.tierOverrides.path, data.tierMoves.path]);
}

export function missingInputs(root: string): string[] {
  const optional = optionalInputs(root);
  return indexInputs(root).filter((input) => !optional.has(input) && !existsSync(input));
}

/**
 * All of `src/` rather than the import graph, because over-reaching costs a rebuild and under-reaching ships a stale
 * judge silently. The rest of `scripts/` cannot change a verdict.
 */
const CODE_INPUTS = [INDEX_BUILD_SCRIPT, "scripts/shared/indexArtifact.ts", "scripts/shared/dataFiles.ts"];
const CODE_INPUT_DIR = "src";
const CODE_INPUT_PATTERN = /\.ts$/;
const CODE_INPUT_SKIP = /^(__tests__|__fixtures__)$/;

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
  reason: "no-artifact" | "missing-input" | "input-newer" | null;
  input?: string;
}

/** A wasted rebuild costs time, and a stale judge is silent and reaches players, so anything unclear rebuilds. */
export function indexStaleness(root: string, outDir = resolve(root, "dist-data")): IndexStaleness {
  const manifest = readIndexManifest(outDir);
  if (manifest === null) return { stale: true, reason: "no-artifact" };
  const builtAt = statSync(resolve(outDir, manifest.index)).mtimeMs;

  const optional = optionalInputs(root);
  for (const input of indexInputs(root)) {
    if (!existsSync(input)) {
      if (optional.has(input)) continue;
      return { stale: true, reason: "missing-input", input };
    }
    // `>=`: a same-millisecond tie is unresolvable, so it breaks toward rebuilding.
    if (statSync(input).mtimeMs >= builtAt) return { stale: true, reason: "input-newer", input };
  }
  return { stale: false, reason: null };
}
