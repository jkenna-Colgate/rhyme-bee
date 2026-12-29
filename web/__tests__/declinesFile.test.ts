import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseDeclines } from "../../src/declines.ts";
import { appendDecline, readDeclineText } from "../declinesFile.ts";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-declines-"));
  path = join(dir, "declines.txt");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const COMMITTED = "# Rulings the editor has already made. Nothing here changes a verdict.\ndocked AA K T\n";

describe("appending a Decline to the standing rulings", () => {
  it("writes the ruling into a file that does not exist yet", () => {
    appendDecline(path, { word: "shellshocked", rhymeKey: "AA K T" });

    expect(parseDeclines(readFileSync(path, "utf8"))).toEqual([
      { word: "shellshocked", rhymeKey: "AA K T" },
    ]);
  });

  it("keeps every ruling already in the file, comments and all", () => {
    writeFileSync(path, COMMITTED);

    appendDecline(path, { word: "lbs", rhymeKey: "AH B AH L" });

    const text = readFileSync(path, "utf8");
    expect(text.startsWith(COMMITTED)).toBe(true);
    expect(parseDeclines(text)).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "lbs", rhymeKey: "AH B AH L" },
    ]);
  });

  it("repairs a missing trailing newline instead of fusing two rulings", () => {
    writeFileSync(path, "# already ruled on\ndocked AA K T");

    appendDecline(path, { word: "lbs", rhymeKey: "AH B AH L" });

    expect(parseDeclines(readFileSync(path, "utf8"))).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "lbs", rhymeKey: "AH B AH L" },
    ]);
  });

  it("does not append into the tail of a hand-written comment", () => {
    writeFileSync(path, "docked AA K T   # heard as a rhyme for `dock`; the reading is right");

    appendDecline(path, { word: "lbs", rhymeKey: "AH B AH L" });

    expect(parseDeclines(readFileSync(path, "utf8"))).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "lbs", rhymeKey: "AH B AH L" },
    ]);
  });

  it("leaves a CRLF file readable rather than fusing onto its last ruling", () => {
    writeFileSync(path, "docked AA K T\r\ntalked AA K T\r\n");

    appendDecline(path, { word: "lbs", rhymeKey: "AH B AH L" });

    expect(parseDeclines(readFileSync(path, "utf8")).map((d) => d.word)).toEqual([
      "docked",
      "talked",
      "lbs",
    ]);
  });

  it("writes no leading blank line into a file that exists but is empty", () => {
    writeFileSync(path, "");

    appendDecline(path, { word: "docked", rhymeKey: "AA K T" });

    expect(readFileSync(path, "utf8")).toBe("docked AA K T\n");
  });

  it("writes no leading blank line into a file holding only whitespace", () => {
    writeFileSync(path, "  \n");

    appendDecline(path, { word: "docked", rhymeKey: "AA K T" });

    expect(readFileSync(path, "utf8")).toBe("docked AA K T\n");
  });

  it("keeps one word's two rulings apart, because the key is the pair", () => {
    appendDecline(path, { word: "docked", rhymeKey: "AA K T" });
    appendDecline(path, { word: "docked", rhymeKey: "AA K" });

    expect(parseDeclines(readFileSync(path, "utf8"))).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "docked", rhymeKey: "AA K" },
    ]);
  });

  it("normalises the word on the way to disk, as the format does", () => {
    appendDecline(path, { word: "  Docked ", rhymeKey: "AA K T" });

    expect(readFileSync(path, "utf8")).toBe("docked AA K T\n");
  });
});

describe("reading the standing rulings", () => {
  it("reads a file that is not there as no rulings at all", () => {
    expect(readDeclineText(path)).toBe("");
    expect(parseDeclines(readDeclineText(path))).toEqual([]);
  });
});
