import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitCsvRow } from "../../../src/pipeline.ts";
import { parseTierOverrides, TIER_OVERRIDE_HEADER } from "../../../src/tierOverride.ts";
import { repoRoot } from "../../shared/repoRoot.ts";

/** The prevalence norms are licensed, and no figure from them is committed (ADR-0013, #360). */
describe("the committed Tier overrides", () => {
  const text = readFileSync(resolve(repoRoot, "data/tier-overrides.csv"), "utf8");
  const lines = text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));

  it("have no column for a prevalence figure, and nor has a new file", () => {
    expect(lines[0]).toBe("word,verdict,decided,note");
    expect(TIER_OVERRIDE_HEADER).toBe("word,verdict,decided,note,locked");
  });

  it("have no row in the shape that held one", () => {
    expect(parseTierOverrides(text)).toHaveLength(lines.length - 1);
  });

  it("hold no number in any cell", () => {
    const numeric = lines.filter((line) => splitCsvRow(line).some((cell) => /^\s*[-+]?\d*\.?\d+\s*$/.test(cell)));
    expect(numeric.map((line) => splitCsvRow(line)[0])).toEqual([]);
  });
});
