import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTestIndex, supplementOf } from "../../src/__fixtures__/index.ts";
import { classifyRuling, judgeQuestion, type RhymeRuling } from "../../src/judge.ts";
import { land, type RuledCandidate } from "../../src/judgeLanding.ts";
import type { RhymeKey } from "../../src/phonology.ts";
import { parseSupplement, SUPPLEMENT_HEADER, type SupplementRow } from "../../src/supplement.ts";
import { appendJudgeReadings, appendSupplementRows } from "../supplementFile.ts";

let dir: string;
let path: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-supplement-"));
  path = join(dir, "supplement.csv");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const written = () => readFileSync(path, "utf8");
const phonemes = (reading: string) => reading.split(" ");

function row(word: string, ...readings: string[]): SupplementRow {
  return { word, readings: readings.map(phonemes), date: "2026-12-29", by: "maintainer", note: "a note (#1)" };
}

describe("appending to the supplement", () => {
  it("writes the header into an empty file, once, and a row a word", () => {
    writeFileSync(path, "");
    appendSupplementRows(path, [row("gleeb", "G L EY1 T")]);
    appendSupplementRows(path, [row("zorp", "Z EY1 T")]);

    expect(written().split("\n").filter((line) => line === SUPPLEMENT_HEADER)).toHaveLength(1);
    expect(parseSupplement(written())).toEqual([row("gleeb", "G L EY1 T"), row("zorp", "Z EY1 T")]);
  });

  it("puts a word written twice in one write in one row, each reading and note once", () => {
    writeFileSync(path, "");
    appendSupplementRows(path, [
      row("gleeb", "G L EY1 T"),
      { ...row("gleeb", "G L EY1 T", "G L IY1 B"), note: "another (#2)" },
      row("gleeb", "G L AA1 B"),
    ]);

    expect(parseSupplement(written())).toEqual([
      { ...row("gleeb", "G L EY1 T", "G L IY1 B", "G L AA1 B"), note: "a note (#1); another (#2)" },
    ]);
  });

  it("starts a fresh line when a hand edit lost the last one", () => {
    writeFileSync(path, supplementOf({ hat: "HH AE1 T" }).trimEnd());
    appendSupplementRows(path, [row("gleeb", "G L EY1 T")]);

    expect(parseSupplement(written()).map((r) => r.word)).toEqual(["hat", "gleeb"]);
  });

  it("leaves the file as it was when there is nothing to write", () => {
    writeFileSync(path, "");
    appendSupplementRows(path, []);

    expect(written()).toBe("");
  });
});

describe("a word that already has a row", () => {
  it("reads only as its correction once one is written, and its old reading is gone from the build", () => {
    writeFileSync(path, supplementOf({ gleeb: "G L EY1 T" }));
    const before = makeTestIndex({ supplement: written() });
    expect(before.adjudicate(before.pinSeed("ate"), "gleeb").outcome).not.toBe("rejected");

    appendSupplementRows(path, [row("gleeb", "G L AE1 T")]);

    const after = makeTestIndex({ supplement: written() });
    expect(after.adjudicate(after.pinSeed("ate"), "gleeb").outcome).toBe("rejected");
    expect(after.adjudicate(after.pinSeed("hat"), "gleeb").outcome).not.toBe("rejected");
  });
});

describe("what the Judge writes", () => {
  function ruledIn(word: string, seedWord: string, rhymeKey: RhymeKey, reading: string): RuledCandidate {
    const question = judgeQuestion({ isWord: true, readings: [] }, rhymeKey);
    if (!("ask" in question)) throw new Error(`${word} is not sent: ${question.setAside}`);
    const ruling: RhymeRuling = { verdict: "rhyme", reading, confidence: "high", why: "stubbed" };
    const wordhood = { word, verdict: "word", confidence: "high", why: "stubbed" } as const;
    return { word, seedWord, rhymeKey, ruling, wordhood, classification: classifyRuling(question.ask, ruling, rhymeKey, wordhood) };
  }
  const land1 = (...candidates: RuledCandidate[]) =>
    land(candidates, { date: "2026-12-29", model: "claude-sonnet-5-5", scheduledSeeds: new Set() }).readings;

  it("keeps both readings of a word it rules in on two Rhyme Keys in one run", () => {
    writeFileSync(path, "");
    appendJudgeReadings(path, land1(
      ruledIn("gleeb", "ate", "EY T", "G L EY1 T"),
      ruledIn("gleeb", "hat", "AE T", "G L AE1 T"),
    ), "2026-12-29");

    expect(parseSupplement(written())).toEqual([{
      word: "gleeb",
      readings: [phonemes("G L EY1 T"), phonemes("G L AE1 T")],
      date: "2026-12-29",
      by: "judge",
      note: "rhyme for ate (#266); rhyme for hat (#266)",
    }]);
    const index = makeTestIndex({ supplement: written() });
    for (const seed of ["ate", "hat"]) {
      expect(index.adjudicate(index.pinSeed(seed), "gleeb").outcome, seed).not.toBe("rejected");
    }
  });

  // The Judge rules on the built index, which has not seen a row written since the last build.
  it("keeps the readings of a row written since the index it ruled on was built", () => {
    writeFileSync(path, supplementOf({ gleeb: "G L EY1 T" }));
    appendJudgeReadings(path, land1(ruledIn("gleeb", "hat", "AE T", "G L AE1 T")), "2026-12-29");

    expect(parseSupplement(written()).at(-1)!.readings).toEqual([phonemes("G L EY1 T"), phonemes("G L AE1 T")]);
  });
});
