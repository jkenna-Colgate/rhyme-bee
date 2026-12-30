import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MANIFEST_FILENAME, writeIndexArtifact } from "../../../scripts/shared/indexArtifact.ts";
import { publishedIndexFiles } from "../indexAssetPlugin.ts";

const ARTIFACT_PATTERN = /^index-[0-9a-f]+\.json$/;

function distDataLike(alsoContaining: string[]): string {
  const dir = mkdtempSync(resolve(tmpdir(), "rhyme-bee-dist-data-"));
  for (const name of alsoContaining) writeFileSync(resolve(dir, name), "irrelevant");
  writeIndexArtifact(dir, '{"index":true}');
  return dir;
}

describe("what dist-data contributes to a deploy", () => {
  it("publishes the current artifact and the manifest that names it", () => {
    const published = publishedIndexFiles(distDataLike([]));

    expect(published).toContain(MANIFEST_FILENAME);
    expect(published.filter((name) => ARTIFACT_PATTERN.test(name))).toHaveLength(1);
    expect(published).toHaveLength(2);
  });

  it("publishes nothing else, however much else is lying about", () => {
    const diagnostics = [
      "dropped-report.json",
      "derived-report.json",
      "probe-85-impact.ts",
      "measure-ablation.ts",
      "suspects.txt",
      "spec-97.md",
      "probe-tomorrow.ts",
    ];
    const published = publishedIndexFiles(distDataLike(diagnostics));

    for (const name of diagnostics) expect(published).not.toContain(name);
  });

  it("sweeps the pre-#117 index.json rather than leaving it to be believed", () => {
    const dir = distDataLike(["index.json"]);

    expect(publishedIndexFiles(dir)).not.toContain("index.json");
    expect(existsSync(resolve(dir, "index.json"))).toBe(false);
  });

  it("has nothing to publish before an index is built", () => {
    const empty = mkdtempSync(resolve(tmpdir(), "rhyme-bee-dist-data-"));

    expect(publishedIndexFiles(empty)).toEqual([]);
  });
});
