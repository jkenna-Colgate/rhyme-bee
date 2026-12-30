import { resolve } from "node:path";
import { loadRhymeIndex } from "../../src/loader.ts";
import type { RhymeIndex } from "../../src/rhymeIndex.ts";
import { indexArtifactPath } from "./indexArtifact.ts";
import { repoRoot } from "./repoRoot.ts";

/** The built Rhyme Index in this checkout's `dist-data/`. Throws when none has been built. */
export function loadIndex(): RhymeIndex {
  return loadRhymeIndex(indexArtifactPath(resolve(repoRoot, "dist-data")));
}
