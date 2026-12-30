import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTestIndex, supplementOf } from "../../src/__fixtures__/index.ts";
import { parseDeclines } from "../../src/declines.ts";
import { parseDemotions } from "../../src/demotions.ts";
import { classifyRuling, judgeQuestion, type RhymeRuling } from "../../src/judge.ts";
import { land, parseRulingRecords, type JudgeRulingRecord, type RuledCandidate } from "../../src/judgeLanding.ts";
import { parseNormalisationExceptions } from "../../src/normalisationExceptions.ts";
import type { RhymeKey } from "../../src/phonology.ts";
import { parseSupplement, SUPPLEMENT_HEADER, type SupplementRow } from "../../src/supplement.ts";
import { parseCandidates, type SupplementCandidate } from "../../src/supplementCandidate.ts";
import { parseTierMoves } from "../../src/tierMoves.ts";
import {
  parseTierOverrides,
  resolveTierOverrides,
  TIER_OVERRIDE_HEADER,
  type TierOverrideRow,
} from "../../src/tierOverride.ts";
import { parseUnconfirmedRhymes, type UnconfirmedRhyme } from "../../src/unconfirmedRhymes.ts";
import { parseDeferredReadings, type DeferredRecord } from "../editorDeferred.ts";
import { openDataFiles, type DataFiles } from "../shared/dataFiles.ts";

let dir: string;
let data: DataFiles;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-data-"));
  data = openDataFiles(dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const phonemes = (reading: string) => reading.split(" ");

function supplementRow(word: string, ...readings: string[]): SupplementRow {
  return { word, readings: readings.map(phonemes), date: "2026-12-29", by: "maintainer", note: "a note (#1)" };
}

function override(word: string, over: Partial<TierOverrideRow> = {}): TierOverrideRow {
  return { word, verdict: "bonus", measured: 1.2119, decided: "2026-08-08T10:00:00.000Z", note: "", ...over };
}

function unconfirmed(word: string, rhymeKey: RhymeKey): UnconfirmedRhyme {
  return { word, rhymeKey, writer: "judge:claude-sonnet-5-5", ruling: "overrule", confidence: "high" };
}

function ruling(word: string): JudgeRulingRecord {
  return {
    date: "2026-12-29", word, rhymeKey: "EY T", seedWord: "ate", model: "claude-sonnet-5-5",
    knew: "overrule", verdict: "no-rhyme", reading: null, confidence: "high", why: "stubbed", landed: "nothing",
  };
}

function deferred(word: string): DeferredRecord {
  return { word, rhymeKey: "EY T", reason: "agent-unavailable", proposed: null, timestamp: "2026-12-29T10:00:00.000Z" };
}

function appeal(word: string): SupplementCandidate {
  return {
    word, seedWord: "ate", seedRhymeKey: "EY T", reason: "does-not-rhyme",
    engineRespelling: null, timestamp: "2026-12-29T10:00:00.000Z",
  };
}

const parsedOverrides = () => parseTierOverrides(data.tierOverrides.text());

/** Each file, how one word is added to it, and the words its own parser then reads. */
const FILES: [name: string, file: () => { path: string; text: () => string }, add: (word: string) => void, words: () => string[]][] = [
  ["supplement.csv", () => data.supplement, (w) => data.supplement.append([supplementRow(w, "G L EY1 T")]), () => parseSupplement(data.supplement.text()).map((r) => r.word)],
  ["declines.txt", () => data.declines, (w) => data.declines.append([{ word: w, rhymeKey: "EY T" }]), () => parseDeclines(data.declines.text()).map((d) => d.word)],
  ["demotions.txt", () => data.demotions, (w) => data.demotions.append([{ word: w, reason: "proper-noun" }]), () => parseDemotions(data.demotions.text()).map((d) => d.word)],
  ["tier-overrides.csv", () => data.tierOverrides, (w) => data.tierOverrides.append([override(w)]), () => parsedOverrides().map((r) => r.word)],
  ["tier-moves.csv", () => data.tierMoves, (w) => data.tierMoves.append([{ word: w, finds: 2, sessions: 2, lowerBound: 0.2236, moved: "2026-12-01T00:00:00.000Z" }]), () => [...parseTierMoves(data.tierMoves.text())]],
  ["normalisation-exceptions.txt", () => data.normalisationExceptions, (w) => data.normalisationExceptions.append([{ word: w, reading: phonemes("F L AW1 R") }]), () => parseNormalisationExceptions(data.normalisationExceptions.text()).entries.map((e) => e.word)],
  ["unconfirmed-rhymes.txt", () => data.unconfirmedRhymes, (w) => data.unconfirmedRhymes.append([unconfirmed(w, "EY T")]), () => parseUnconfirmedRhymes(data.unconfirmedRhymes.text()).entries.map((e) => e.word)],
  ["judge-rulings.jsonl", () => data.judgeRulings, (w) => data.judgeRulings.append([ruling(w)]), () => parseRulingRecords(data.judgeRulings.text()).records.map((r) => r.word)],
  ["deferred-readings.jsonl", () => data.deferredReadings, (w) => data.deferredReadings.append([deferred(w)]), () => parseDeferredReadings(data.deferredReadings.text()).map((r) => r.word)],
  ["supplement-candidates.jsonl", () => data.appeals, (w) => data.appeals.append([appeal(w)]), () => parseCandidates(data.appeals.text()).map((c) => c.word)],
];

describe.each(FILES)("%s", (name, file, add, words) => {
  const onDisk = () => readFileSync(join(dir, name), "utf8");

  it("is in the folder that was opened", () => {
    expect(file().path).toBe(join(dir, name));
    expect(basename(file().path)).toBe(name);
  });

  it("repairs a missing last newline instead of fusing two lines", () => {
    add("hat");
    writeFileSync(join(dir, name), onDisk().trimEnd());

    add("gleeb");

    expect(words()).toEqual(["hat", "gleeb"]);
  });

  it("keeps every byte already there, CRLF included", () => {
    add("hat");
    const crlf = onDisk().replaceAll("\n", "\r\n");
    writeFileSync(join(dir, name), crlf);

    add("gleeb");

    expect(onDisk().startsWith(crlf)).toBe(true);
    expect(words()).toEqual(["hat", "gleeb"]);
  });

  it("writes an empty or blank file as it writes a missing one", () => {
    add("gleeb");
    const fresh = onDisk();
    for (const blank of ["", "  \n"]) {
      writeFileSync(join(dir, name), blank);
      add("gleeb");
      expect(onDisk()).toBe(fresh);
    }
    expect(words()).toEqual(["gleeb"]);
  });
});

describe("a file that is not there", () => {
  it("is empty for every file but the supplement", () => {
    for (const [name, file] of FILES) if (name !== "supplement.csv") expect(file().text(), name).toBe("");
  });

  it("is an error for the supplement", () => {
    expect(() => data.supplement.text()).toThrow("supplement.csv");
  });
});

describe("nothing to add", () => {
  it("leaves every file unwritten, so no input of the index looks newer than it is", () => {
    data.supplement.append([]);
    data.tierMoves.append([]);
    data.unconfirmedRhymes.append([]);
    data.judgeRulings.append([]);
    data.deferredReadings.append([]);
    data.appeals.append([]);

    for (const [name] of FILES) expect(() => readFileSync(join(dir, name)), name).toThrow("ENOENT");
  });
});

describe("a hand-written comment at the end of a file", () => {
  it.each([
    ["declines.txt", "docked AA K T   # heard as a rhyme for `dock`; the reading is right"],
    ["demotions.txt", "heinz proper-noun  # H. J. Heinz"],
    ["normalisation-exceptions.txt", "power P AW1 R  # by hand"],
  ])("does not swallow the line added to %s", (name, line) => {
    const [, , add, words] = FILES.find((f) => f[0] === name)!;
    writeFileSync(join(dir, name), line);

    add("gleeb");

    expect(words()).toEqual([line.split(" ")[0], "gleeb"]);
  });
});

describe("the supplement", () => {
  const rows = () => parseSupplement(data.supplement.text());

  it("writes its header once", () => {
    data.supplement.append([supplementRow("gleeb", "G L EY1 T")]);
    data.supplement.append([supplementRow("zorp", "Z EY1 T")]);

    expect(data.supplement.text().split("\n").filter((line) => line === SUPPLEMENT_HEADER)).toHaveLength(1);
    expect(rows()).toEqual([supplementRow("gleeb", "G L EY1 T"), supplementRow("zorp", "Z EY1 T")]);
  });

  it("puts a word written twice in one write in one row, each reading and note once", () => {
    data.supplement.append([
      supplementRow("gleeb", "G L EY1 T"),
      { ...supplementRow("gleeb", "G L EY1 T", "G L IY1 B"), note: "another (#2)" },
      supplementRow("gleeb", "G L AA1 B"),
    ]);

    expect(rows()).toEqual([
      { ...supplementRow("gleeb", "G L EY1 T", "G L IY1 B", "G L AA1 B"), note: "a note (#1); another (#2)" },
    ]);
  });

  it("reads a corrected word only as its correction, and its old reading is gone from the build", () => {
    writeFileSync(data.supplement.path, supplementOf({ gleeb: "G L EY1 T" }));
    const before = makeTestIndex({ supplement: data.supplement.text() });
    expect(before.adjudicate(before.pinSeed("ate"), "gleeb").outcome).not.toBe("rejected");

    data.supplement.append([supplementRow("gleeb", "G L AE1 T")]);

    const after = makeTestIndex({ supplement: data.supplement.text() });
    expect(after.adjudicate(after.pinSeed("ate"), "gleeb").outcome).toBe("rejected");
    expect(after.adjudicate(after.pinSeed("hat"), "gleeb").outcome).not.toBe("rejected");
  });

  describe("what the Judge writes to it", () => {
    function ruledIn(word: string, seedWord: string, rhymeKey: RhymeKey, reading: string): RuledCandidate {
      const question = judgeQuestion({ isWord: true, readings: [] }, rhymeKey);
      if (!("ask" in question)) throw new Error(`${word} is not sent: ${question.setAside}`);
      const rhyme: RhymeRuling = { verdict: "rhyme", reading, confidence: "high", why: "stubbed" };
      const wordhood = { word, verdict: "word", confidence: "high", why: "stubbed" } as const;
      return { word, seedWord, rhymeKey, ruling: rhyme, wordhood, classification: classifyRuling(question.ask, rhyme, rhymeKey, wordhood) };
    }
    const readingsFrom = (...candidates: RuledCandidate[]) =>
      land(candidates, { date: "2026-12-29", model: "claude-sonnet-5-5", scheduledSeeds: new Set() }).readings;

    it("keeps both readings of a word it rules in on two Rhyme Keys in one run", () => {
      writeFileSync(data.supplement.path, "");
      data.supplement.appendJudgeReadings(readingsFrom(
        ruledIn("gleeb", "ate", "EY T", "G L EY1 T"),
        ruledIn("gleeb", "hat", "AE T", "G L AE1 T"),
      ), "2026-12-29");

      expect(rows()).toEqual([{
        word: "gleeb",
        readings: [phonemes("G L EY1 T"), phonemes("G L AE1 T")],
        date: "2026-12-29",
        by: "judge",
        note: "rhyme for ate (#266); rhyme for hat (#266)",
      }]);
      const index = makeTestIndex({ supplement: data.supplement.text() });
      for (const seed of ["ate", "hat"]) {
        expect(index.adjudicate(index.pinSeed(seed), "gleeb").outcome, seed).not.toBe("rejected");
      }
    });

    // The Judge rules on the built index, which has not seen a row written since the last build.
    it("keeps the readings of a row written since the index it ruled on was built", () => {
      writeFileSync(data.supplement.path, supplementOf({ gleeb: "G L EY1 T" }));
      data.supplement.appendJudgeReadings(readingsFrom(ruledIn("gleeb", "hat", "AE T", "G L AE1 T")), "2026-12-29");

      expect(rows().at(-1)!.readings).toEqual([phonemes("G L EY1 T"), phonemes("G L AE1 T")]);
    });
  });
});

describe("the Tier overrides", () => {
  it("write their header once, and none over a file holding only its header", () => {
    writeFileSync(data.tierOverrides.path, TIER_OVERRIDE_HEADER);
    data.tierOverrides.append([override("counterthrust")]);
    data.tierOverrides.append([override("misadjust", { verdict: "answer-rare", measured: 0.8149 })]);

    expect(data.tierOverrides.text().split("\n").filter((line) => line === TIER_OVERRIDE_HEADER)).toHaveLength(1);
    expect(parsedOverrides()).toEqual([
      override("counterthrust"),
      override("misadjust", { verdict: "answer-rare", measured: 0.8149 }),
    ]);
  });

  it("keep a word's history and let the last row win, reversal and all", () => {
    data.tierOverrides.append([override("counterthrust", { verdict: "bonus" })]);
    data.tierOverrides.append([override("counterthrust", { verdict: "none" })]);

    expect(resolveTierOverrides(parsedOverrides()).get("counterthrust")).toMatchObject({ verdict: "none", rows: 2 });
  });
});

describe("the Tier moves", () => {
  it("open a new file by saying what it is, once", () => {
    const move = { finds: 2, sessions: 2, lowerBound: 0.2236, moved: "2026-12-01T00:00:00.000Z" };
    data.tierMoves.append([{ word: "objurgate", ...move }]);
    data.tierMoves.append([{ word: "servility", ...move }]);

    expect(data.tierMoves.text()).toMatch(/^# Tier moves from Session Records/);
    expect(data.tierMoves.text().split("\n").slice(-4)).toEqual([
      "word,moved,finds,sessions,lower_bound",
      "objurgate,2026-12-01T00:00:00.000Z,2,2,0.2236",
      "servility,2026-12-01T00:00:00.000Z,2,2,0.2236",
      "",
    ]);
  });
});

describe("taking a pair off the Unconfirmed Rhymes", () => {
  const LIST = [
    "# a comment the list keeps",
    "clique judge:claude-sonnet-5-5 overrule high IH K",
    "clique judge:claude-sonnet-5-5 overrule high IY K",
    "hat judge:claude-sonnet-5-5 overrule high EY T",
  ].join("\n");

  it("removes only that pair's line, and leaves the rest as written", () => {
    writeFileSync(data.unconfirmedRhymes.path, LIST);

    expect(data.unconfirmedRhymes.remove("clique", "IH K")).toBe(true);

    expect(data.unconfirmedRhymes.text()).toBe(LIST.replace("clique judge:claude-sonnet-5-5 overrule high IH K\n", ""));
  });

  it("writes nothing for a pair that is not listed, or a list that is not there", () => {
    expect(data.unconfirmedRhymes.remove("clique", "IH K")).toBe(false);
    expect(() => readFileSync(data.unconfirmedRhymes.path)).toThrow("ENOENT");
  });
});
