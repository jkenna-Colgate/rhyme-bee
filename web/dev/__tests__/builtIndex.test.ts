import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KNOWNNESS_THRESHOLD, buildTestIndex } from "../../../src/__fixtures__/index.ts";
import { serialise } from "../../../src/serialise.ts";
import { writeIndexArtifact } from "../../../scripts/shared/indexArtifact.ts";
import { makeIndexCache } from "../builtIndex.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-built-index-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function writeArtifact(knownnessThreshold: number): string {
  const { data } = buildTestIndex({ knownnessThreshold });
  const contents = JSON.stringify(
    serialise(data, { knownnessThreshold }, { cmudict: "fixture" }),
  );
  return join(dir, writeIndexArtifact(dir, contents).index);
}

describe("makeIndexCache", () => {
  it("parses the artifact once and answers the second ask from the copy", () => {
    writeArtifact(0);
    const cache = makeIndexCache(dir);
    const first = cache.index();

    writeArtifact(1);

    expect(cache.index()).toBe(first);
    expect(cache.knownnessThreshold()).toBe(0);
  });

  it("reads the new artifact on the ask after forget", () => {
    writeArtifact(0);
    const cache = makeIndexCache(dir);
    const stale = cache.index();
    expect(cache.knownnessThreshold()).toBe(0);

    writeArtifact(1);
    cache.forget();

    expect(cache.index()).not.toBe(stale);
    expect(cache.knownnessThreshold()).toBe(1);
  });

  it("reports the artifact's own Answer/Bonus threshold, not the environment's", () => {
    writeArtifact(0);

    expect(makeIndexCache(dir).knownnessThreshold()).toBe(0);
    expect(makeIndexCache(dir).knownnessThreshold()).not.toBe(KNOWNNESS_THRESHOLD);
  });

  it("holds an index parsed from a file the next build has already swept away", () => {
    const superseded = writeArtifact(0);
    const cache = makeIndexCache(dir);
    const held = cache.index();

    const current = writeArtifact(1);

    expect(current).not.toBe(superseded);
    expect(existsSync(superseded)).toBe(false);
    expect(cache.index()).toBe(held);

    cache.forget();
    expect(cache.knownnessThreshold()).toBe(1);
  });
});
