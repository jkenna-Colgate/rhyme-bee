import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { indexInputs, indexStaleness, missingInputs, writeIndexArtifact } from "../indexArtifact.ts";
import { openDataFiles } from "../dataFiles.ts";
import { repoRoot } from "../repoRoot.ts";

const scheduleIn = (root: string) => openDataFiles(resolve(root, "data")).schedule.path;

function inputsOf(root: string): string[] {
  return indexInputs(root).map((path) => path.slice(root.length).replace(/\\/g, "/"));
}

const now = Date.now();
const DAY_AGO = new Date(now - 24 * 60 * 60 * 1000);
const HOUR_AGO = new Date(now - 60 * 60 * 1000);

function touch(path: string, at: Date = new Date()): void {
  utimesSync(path, at, at);
}

/** Timestamps are set by hand: a filesystem's own can be too coarse to order two quick writes. */
function repo(skip: string[] = []): { root: string; artifact: string } {
  const root = mkdtempSync(resolve(tmpdir(), "rhyme-bee-staleness-"));
  mkdirSync(resolve(root, "src/__tests__"), { recursive: true });
  writeFileSync(resolve(root, "src/normalise.ts"), "// the rules");
  writeFileSync(resolve(root, "src/__tests__/normalise.test.ts"), "// the tests");

  for (const input of indexInputs(root)) {
    if (skip.some((name) => input.endsWith(name))) continue;
    mkdirSync(resolve(input, ".."), { recursive: true });
    writeFileSync(input, "input");
    touch(input, DAY_AGO);
  }
  mkdirSync(resolve(root, "scripts/explore"), { recursive: true });
  writeFileSync(scheduleIn(root), "{}");
  writeFileSync(resolve(root, "scripts/explore/play.ts"), "// the REPL");

  const outDir = resolve(root, "dist-data");
  mkdirSync(outDir, { recursive: true });
  const manifest = writeIndexArtifact(outDir, "the index");
  const artifact = resolve(outDir, manifest.index);
  touch(artifact, HOUR_AGO);
  return { root, artifact };
}

describe("the Rhyme Index input list", () => {
  const inputs = inputsOf(repoRoot);

  it("holds every file the build reads", () => {
    expect(inputs).toEqual(
      expect.arrayContaining([
        "/data/sources.json",
        "/data/cmudict.dict",
        "/data/words.txt",
        "/data/names.txt",
        "/data/prevalence.csv",
        "/data/demotions.txt",
        "/data/supplement.csv",
        "/data/tier-overrides.csv",
        "/data/tier-moves.csv",
        "/data/normalisation-exceptions.txt",
      ]),
    );
  });

  it("holds every data file build-index.ts names, read from the script itself", () => {
    const script = readFileSync(resolve(repoRoot, "scripts/index/build-index.ts"), "utf8");
    const sources = [...script.matchAll(/\bread\("([^"]+)"\)/g)].map((m) => `/data/${m[1]}`);
    const files = openDataFiles(resolve(repoRoot, "data"));
    const rulings = [...script.matchAll(/\bfiles\.(\w+)\.text\(\)/g)].map((m) => {
      const { path } = files[m[1] as Exclude<keyof typeof files, "folder" | "writeHeld">];
      return path.replace(repoRoot, "").replaceAll("\\", "/");
    });
    expect(sources).toContain("/data/words.txt");
    expect(rulings).toContain("/data/unconfirmed-rhymes.txt");
    expect(inputs).toEqual(expect.arrayContaining([...sources, ...rulings]));
  });

  it("can commit the supplement and the two Tier layers despite the blanket csv ignore", () => {
    for (const path of ["data/supplement.csv", "data/tier-overrides.csv", "data/tier-moves.csv"]) {
      const ignored = spawnSync("git", ["check-ignore", "-q", path], { cwd: repoRoot });
      expect(ignored.status, path).toBe(1);
    }
  });

  it("holds the committed source checksums", () => {
    // A pulled commit that re-pins a source changes no source file here, so only this input makes the
    // deploy rebuild.
    expect(inputs).toContain("/data/sources.sha256");
  });

  it("does not hold the committed schedule", () => {
    // The web bundle reads the schedule; the Rhyme Index never does.
    expect(inputs).not.toContain("/data/schedule.json");
  });

  it("holds the build's own source, data being only half of what it reads", () => {
    expect(inputs).toContain("/scripts/index/build-index.ts");
    expect(inputs).toContain("/src/normalise.ts");
    // A named script that is not there makes every deploy rebuild.
    const scripts = inputs.filter((path) => path.startsWith("/scripts/"));
    expect(scripts.filter((path) => !existsSync(resolve(repoRoot, `.${path}`)))).toEqual([]);
  });

  it("leaves out the tests and fixtures beside that source", () => {
    expect(inputs.filter((path) => path.includes("__tests__"))).toEqual([]);
    expect(inputs.filter((path) => path.includes("__fixtures__"))).toEqual([]);
  });
});

describe("what the build cannot do without", () => {
  it("is nothing in a full folder, or in one with no Tier overrides or moves yet", () => {
    expect(missingInputs(repo().root)).toEqual([]);
    expect(missingInputs(repo(["tier-overrides.csv", "tier-moves.csv"]).root)).toEqual([]);
  });

  it("names a missing Demotion list, which reads as no Demotions", () => {
    const { root } = repo(["demotions.txt"]);
    expect(missingInputs(root)).toEqual([resolve(root, "data/demotions.txt")]);
  });
});

describe("the staleness predicate", () => {
  it("reports fresh when nothing is newer than the artifact", () => {
    expect(indexStaleness(repo().root)).toEqual({ stale: false, reason: null });
  });

  it("reports stale when a data input is newer than the artifact", () => {
    const { root } = repo();
    touch(resolve(root, "data/supplement.csv"));
    expect(indexStaleness(root)).toEqual({
      stale: true,
      reason: "input-newer",
      input: resolve(root, "data/supplement.csv"),
    });
  });

  it("reports stale when the build's own source is newer than the artifact", () => {
    const { root } = repo();
    touch(resolve(root, "src/normalise.ts"));
    expect(indexStaleness(root).stale).toBe(true);
  });

  it("reports stale when an input is missing", () => {
    // `words.txt` and `names.txt` are gitignored, so a fresh clone has neither.
    const root = mkdtempSync(resolve(tmpdir(), "rhyme-bee-staleness-"));
    mkdirSync(resolve(root, "dist-data"), { recursive: true });
    writeIndexArtifact(resolve(root, "dist-data"), "the index");
    const staleness = indexStaleness(root);
    expect(staleness.stale).toBe(true);
    expect(staleness.reason).toBe("missing-input");
  });

  it("does not report stale when only tier-overrides.csv is missing", () => {
    // The build reads a missing override file as an empty one.
    const { root } = repo(["tier-overrides.csv"]);
    expect(indexStaleness(root)).toEqual({ stale: false, reason: null });
  });

  it("reports stale once tier-overrides.csv exists and is newer than the artifact", () => {
    const { root } = repo();
    touch(resolve(root, "data/tier-overrides.csv"));
    expect(indexStaleness(root)).toEqual({
      stale: true,
      reason: "input-newer",
      input: resolve(root, "data/tier-overrides.csv"),
    });
  });

  it("does not report stale when only tier-moves.csv is missing", () => {
    const { root } = repo(["tier-moves.csv"]);
    expect(indexStaleness(root)).toEqual({ stale: false, reason: null });
  });

  it("reports stale once tier-moves.csv is newer than the artifact", () => {
    const { root } = repo();
    touch(resolve(root, "data/tier-moves.csv"));
    expect(indexStaleness(root)).toEqual({
      stale: true,
      reason: "input-newer",
      input: resolve(root, "data/tier-moves.csv"),
    });
  });

  it("reports stale when no index has been built at all", () => {
    const root = mkdtempSync(resolve(tmpdir(), "rhyme-bee-staleness-"));
    expect(indexStaleness(root)).toEqual({ stale: true, reason: "no-artifact" });
  });

  it("does not report stale when only the committed schedule was touched", () => {
    const { root } = repo();
    touch(scheduleIn(root));
    expect(indexStaleness(root).stale).toBe(false);
  });

  it("does not report stale when a script the Index never reads was touched", () => {
    const { root } = repo();
    touch(resolve(root, "scripts/explore/play.ts"));
    expect(indexStaleness(root).stale).toBe(false);
  });

  it("breaks a same-instant tie toward rebuilding", () => {
    const { root, artifact } = repo();
    const at = new Date(now - 90 * 60 * 1000);
    touch(artifact, at);
    touch(resolve(root, "data/cmudict.dict"), at);
    expect(indexStaleness(root).stale).toBe(true);
  });
});
