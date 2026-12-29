import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseDemotions } from "../../src/demotions.ts";
import { appendDemotion, readDemotionText } from "../demotionFile.ts";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-demotions-"));
  path = join(dir, "demotions.txt");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const COMMITTED = "# names the upstream word list wrongly calls words\nheinz proper-noun\n";

describe("appending a demotion to the committed list", () => {
  it("writes the entry into a file that does not exist yet", () => {
    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(parseDemotions(readFileSync(path, "utf8"))).toEqual([
      { word: "algiers", reason: "proper-noun" },
    ]);
  });

  it("keeps every entry already in the file, comments and all", () => {
    writeFileSync(path, COMMITTED);

    appendDemotion(path, { word: "lbs", reason: "not-a-known-word" });

    const text = readFileSync(path, "utf8");
    expect(text.startsWith(COMMITTED)).toBe(true);
    expect(parseDemotions(text)).toEqual([
      { word: "heinz", reason: "proper-noun" },
      { word: "lbs", reason: "not-a-known-word" },
    ]);
  });

  it("repairs a missing trailing newline instead of fusing two entries", () => {
    writeFileSync(path, "# a surname, not a word\nheinz proper-noun");

    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(parseDemotions(readFileSync(path, "utf8"))).toEqual([
      { word: "heinz", reason: "proper-noun" },
      { word: "algiers", reason: "proper-noun" },
    ]);
  });

  it("does not append into the tail of a hand-written comment", () => {
    writeFileSync(path, "heinz proper-noun  # H. J. Heinz");

    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(parseDemotions(readFileSync(path, "utf8"))).toEqual([
      { word: "heinz", reason: "proper-noun" },
      { word: "algiers", reason: "proper-noun" },
    ]);
  });

  it("leaves a CRLF file readable rather than fusing onto its last entry", () => {
    writeFileSync(path, "heinz proper-noun\r\nmarx proper-noun\r\n");

    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(parseDemotions(readFileSync(path, "utf8")).map((d) => d.word)).toEqual([
      "heinz",
      "marx",
      "algiers",
    ]);
  });

  it("writes no leading blank line into a file that exists but is empty", () => {
    writeFileSync(path, "");

    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(readFileSync(path, "utf8")).toBe("algiers proper-noun\n");
  });

  it("writes no leading blank line into a file holding only whitespace", () => {
    writeFileSync(path, "  \n");

    appendDemotion(path, { word: "algiers", reason: "proper-noun" });

    expect(readFileSync(path, "utf8")).toBe("algiers proper-noun\n");
  });

  it("appends the reason that was chosen, not a default", () => {
    appendDemotion(path, { word: "oct", reason: "not-a-known-word" });
    appendDemotion(path, { word: "troy", reason: "proper-noun" });

    expect(parseDemotions(readFileSync(path, "utf8"))).toEqual([
      { word: "oct", reason: "not-a-known-word" },
      { word: "troy", reason: "proper-noun" },
    ]);
  });
});

describe("reading the demotion list", () => {
  it("reads a file that is not there as no demotions at all", () => {
    expect(readDemotionText(path)).toBe("");
    expect(parseDemotions(readDemotionText(path))).toEqual([]);
  });
});
