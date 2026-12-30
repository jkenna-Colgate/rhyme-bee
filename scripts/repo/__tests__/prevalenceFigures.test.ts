import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { splitCsvRow } from "../../../src/pipeline.ts";
import { parseTierOverrides, TIER_OVERRIDE_HEADER } from "../../../src/tierOverride.ts";
import { repoRoot } from "../../shared/repoRoot.ts";

// The prevalence norms are licensed, and no figure from them is committed (ADR-0013, #360).

const isNumeric = (text: string): boolean => /^\s*[-+]?\d*\.?\d+\s*$/.test(text);
const holdsDecimal = (note: string): boolean => /\.\d/.test(note);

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
    const numeric = lines.filter((line) => splitCsvRow(line).some(isNumeric));
    expect(numeric.map((line) => splitCsvRow(line)[0])).toEqual([]);
  });

  it("hold no decimal number inside a note", () => {
    expect(["prevalence 2.5", "measured at .5, so kept"].filter(holdsDecimal)).toHaveLength(2);
    expect(holdsDecimal("Batch 2026-11-16: written in on /AE T/ for hat.")).toBe(false);

    const decimal = parseTierOverrides(text).filter(({ note }) => holdsDecimal(note));
    expect(decimal.map(({ word }) => word)).toEqual([]);
  });
});

function numbersIn(value: unknown, path = ""): string[] {
  if (typeof value === "number" || (typeof value === "string" && isNumeric(value))) return [path];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => numbersIn(inner, `${path}.${key}`));
}

const prevalencePaths = (report: unknown): string[] =>
  numbersIn(report).filter((path) => /knownness|prevalence|\.writtenInAnswers\.decided\./i.test(path));

describe("the committed run reports", () => {
  it("are caught holding a word's figure, under its old name or another", () => {
    const report = (entry: object) => ({ writtenInAnswers: { answerLine: 1, listed: 1, decided: [{ word: "cat", ...entry }] } });

    expect(prevalencePaths(report({ knownness: "at-or-above-answer-line" }))).toEqual([]);
    expect(prevalencePaths(report({ knownness: 2.5 }))).toEqual([".writtenInAnswers.decided.0.knownness"]);
    expect(prevalencePaths(report({ knownness: "2.50" }))).toEqual([".writtenInAnswers.decided.0.knownness"]);
    expect(prevalencePaths(report({ measured: 2.5 }))).toEqual([".writtenInAnswers.decided.0.measured"]);
  });

  const folder = resolve(repoRoot, "data/judge-runs");

  it.each(readdirSync(folder))("%s holds no prevalence figure", (name) => {
    expect(prevalencePaths(JSON.parse(readFileSync(resolve(folder, name), "utf8")))).toEqual([]);
  });
});
