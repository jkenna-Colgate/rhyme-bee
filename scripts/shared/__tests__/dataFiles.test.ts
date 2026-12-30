import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTestIndex, supplementOf } from "../../../src/__fixtures__/index.ts";
import type { BatchEntry } from "../../../src/batch.ts";
import { parseDeclines } from "../../../src/declines.ts";
import { parseDemotions } from "../../../src/demotions.ts";
import { classifyRuling, judgeQuestion, type RhymeRuling } from "../../../src/judge.ts";
import { land, parseRulingRecords, type JudgeRulingRecord, type RuledCandidate } from "../../../src/judgeLanding.ts";
import { parseNormalisationExceptions } from "../../../src/normalisationExceptions.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import { WEEKDAYS } from "../../../src/schedule.ts";
import { parseSupplement, SUPPLEMENT_HEADER, supplementReadings, type SupplementRow } from "../../../src/supplement.ts";
import { parseCandidates, type SupplementCandidate } from "../../../src/supplementCandidate.ts";
import { parseTierMoves } from "../../../src/tierMoves.ts";
import {
  parseTierOverrides,
  resolveTierOverrides,
  TIER_OVERRIDE_HEADER,
  type TierOverrideRow,
} from "../../../src/tierOverride.ts";
import { parseUnconfirmedRhymes, type UnconfirmedRhyme } from "../../../src/unconfirmedRhymes.ts";
import { parseDeferredReadings, type DeferredRecord } from "../../editor/editorDeferred.ts";
import { holdingDataFiles, openDataFiles, type DataFiles } from "../dataFiles.ts";
import { repoRoot } from "../repoRoot.ts";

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

describe("lines held back before they are written", () => {
  const TWO_FILES = (files: DataFiles) => {
    files.declines.append([{ word: "gleeb", rhymeKey: "EY T" }]);
    files.demotions.append([{ word: "kate", reason: "proper-noun" }, { word: "heinz", reason: "proper-noun" }]);
  };
  const held = (add: (files: DataFiles) => void) => {
    const holding = holdingDataFiles(dir);
    add(holding.data);
    return holding.lines;
  };

  it("write nothing until asked, and then what an ordinary write would have", () => {
    const lines = held(TWO_FILES);
    expect([data.declines.text(), data.demotions.text()]).toEqual(["", ""]);

    data.writeHeld(lines);

    expect([data.declines.text(), data.demotions.text()]).toEqual(["gleeb EY T\n", "kate proper-noun\nheinz proper-noun\n"]);
  });

  it("are finished by a second write that a stop cut short, with nothing there twice", () => {
    const lines = held(TWO_FILES);
    data.writeHeld(lines.slice(0, 2));

    data.writeHeld(lines);

    expect([data.declines.text(), data.demotions.text()]).toEqual(["gleeb EY T\n", "kate proper-noun\nheinz proper-noun\n"]);
  });

  it("are known as written after a hand edit adds to the file or changes its line endings", () => {
    const lines = held(TWO_FILES);
    data.writeHeld(lines);
    const edited = `# by hand\r\n${data.demotions.text().replaceAll("\n", "\r\n")}zorp not-a-word\r\n`;
    writeFileSync(data.demotions.path, edited);

    data.writeHeld(lines);

    expect(data.demotions.text()).toBe(edited);
  });

  it("are written when the file held the same line before, as a correction made back again does", () => {
    const row = supplementRow("gleeb", "G L EY1 T");
    data.supplement.append([row]);
    data.supplement.append([supplementRow("gleeb", "G L AE1 T")]);
    const lines = held((files) => files.supplement.append([row]));

    data.writeHeld(lines);
    data.writeHeld(lines);

    expect(parseSupplement(data.supplement.text()).map((r) => r.readings.join())).toEqual(["G,L,EY1,T", "G,L,AE1,T", "G,L,EY1,T"]);
  });

  it("start a missing file with its header", () => {
    data.writeHeld(held((files) => files.tierOverrides.append([override("counterthrust")])));

    expect(data.tierOverrides.text().startsWith(`${TIER_OVERRIDE_HEADER}\n`)).toBe(true);
  });

  it("keep the readings a word was given by hand while the Judge's was held, and replace them for a maintainer's ruling", () => {
    writeFileSync(data.supplement.path, supplementOf({ hat: "HH AE1 T" }));
    const judges = held((files) => files.supplement.appendJudgeReadings([{ word: "gleeb", phonemes: phonemes("G L EY1 T"), seedWord: "ate" }], "2026-12-29"));
    const maintainers = held((files) => files.supplement.append([supplementRow("zorp", "Z EY1 T")]));
    data.supplement.append([supplementRow("gleeb", "G L IY1 B"), supplementRow("zorp", "Z IY1 P")]);

    data.writeHeld([...judges, ...maintainers]);

    const newest = supplementReadings(data.supplement.text());
    expect(newest.get("gleeb")).toEqual([phonemes("G L IY1 B"), phonemes("G L EY1 T")]);
    expect(newest.get("zorp")).toEqual([phonemes("Z EY1 T")]);
  });
});

/** A Schedule file with fields, at each level, that no code here knows. */
const SCHEDULE_FILE = {
  generated: "2026-08-06",
  startDate: "2026-08-03",
  lapStart: "2026-08-03",
  reviewedBy: "the maintainer",
  band: { min: 20, max: 120 },
  scoring: { rareKnownnessCutoff: 1.278, rareBonus: 2, rankLadder: [{ threshold: 0, label: "Beginner" }] },
  days: ["trick", "cage", "docked", "bed", "hat", "ate", "week"].map((seed, i) => ({
    date: `2026-08-0${i + 3}`, weekday: WEEKDAYS[i]!, week: 1, seed, rhymeKey: "EY T", answerCount: 30, difficulty: 0.1, why: `for ${seed}`,
  })),
  note: "Edit by hand.",
};
const asWritten = (file: unknown) => `${JSON.stringify(file, null, 2)}\n`;
const committed = (name: string) => readFileSync(resolve(repoRoot, "data", name), "utf8");

describe("the Schedule", () => {
  const onDisk = () => readFileSync(join(dir, "schedule.json"), "utf8");
  const start = (text = asWritten(SCHEDULE_FILE)) => writeFileSync(join(dir, "schedule.json"), text);

  it("is read from the folder that was opened, with the scoring it was dealt under", () => {
    start();

    expect(data.schedule.path).toBe(join(dir, "schedule.json"));
    expect(data.schedule.read()).toEqual({
      startDate: "2026-08-03", lapStart: "2026-08-03", band: { min: 20, max: 120 }, days: SCHEDULE_FILE.days,
    });
    expect(data.schedule.scoring()).toEqual(SCHEDULE_FILE.scoring);
  });

  it("is an error when it is not there, and is not started by a rewrite", () => {
    expect(data.schedule.exists()).toBe(false);
    expect(() => data.schedule.read()).toThrow("schedule.json");
    expect(() => data.schedule.scoring()).toThrow("schedule.json");
    expect(() => data.schedule.rewrite({ days: [] })).toThrow("schedule.json");
    expect(data.schedule.exists()).toBe(false);
  });

  it("is an error when it does not read as a Schedule", () => {
    start(asWritten({ ...SCHEDULE_FILE, days: [{ seed: "trick" }] }));
    expect(() => data.schedule.read()).toThrow(/schedule\.json is not a readable schedule/);
  });

  it.each([["a file with fields no code knows", asWritten(SCHEDULE_FILE)], ["the committed file", committed("schedule.json")]])(
    "comes back the same from a rewrite that changes nothing: %s",
    (_name, text) => {
      start(text);
      const { lapStart, band, days } = data.schedule.read();

      data.schedule.rewrite({ days });
      expect(onDisk()).toBe(text);
      data.schedule.rewrite({ lapStart, band, days });
      expect(onDisk()).toBe(text);
    },
  );

  it("changes only what it is given, where it stands, and carries every other field through", () => {
    start();
    const days = data.schedule.read().days.map((d) => (d.seed === "cage" ? { ...d, seed: "page", answerCount: 41 } : d));

    data.schedule.rewrite({ band: { min: 10, max: 120 }, days });

    expect(onDisk()).toBe(asWritten(SCHEDULE_FILE)
      .replace('"min": 20', '"min": 10')
      .replace('"seed": "cage",\n      "rhymeKey": "EY T",\n      "answerCount": 30', '"seed": "page",\n      "rhymeKey": "EY T",\n      "answerCount": 41'));
  });

  it("carries through a hand edit made since it was read", () => {
    start();
    const { days } = data.schedule.read();
    start(asWritten({ ...SCHEDULE_FILE, note: "Edited while the command ran." }));

    data.schedule.rewrite({ days });

    expect(JSON.parse(onDisk()).note).toBe("Edited while the command ran.");
  });

  it("is started, or replaced whole, by a deal", () => {
    const { reviewedBy, ...dealt } = SCHEDULE_FILE;
    data.schedule.deal(dealt);
    expect(onDisk()).toBe(asWritten(dealt));
    expect(data.schedule.exists()).toBe(true);

    start();
    data.schedule.deal(dealt);
    expect(onDisk()).toBe(asWritten(dealt));
  });
});

describe("a file rewritten whole", () => {
  const line = "clique judge:claude-sonnet-5-5 overrule high IH K\n";
  it.each([
    ["the Schedule", "schedule.json", asWritten(SCHEDULE_FILE), () => data.schedule.rewrite({ days: [] })],
    ["the Unconfirmed Rhymes, one taken off", "unconfirmed-rhymes.txt", line, () => data.unconfirmedRhymes.remove("clique", "IH K")],
    ["the Batch record", "batches.json", '{"seeds": {}}', () => data.batches.add([])],
  ])("leaves the old one whole until the new one takes its place: %s", (_name, name, text, rewrite) => {
    const path = join(dir, name);
    const theOldFile = join(dir, "the-old-file");
    writeFileSync(path, text);
    linkSync(path, theOldFile);

    rewrite();

    expect(readFileSync(path, "utf8")).not.toBe(text);
    expect(readFileSync(theOldFile, "utf8")).toBe(text);
  });
});

describe("the Batch record", () => {
  const onDisk = () => readFileSync(join(dir, "batches.json"), "utf8");
  const passed: BatchEntry = {
    date: "2026-12-29", rhymeKey: "IH K", trust: "pass", failuresPerLook: [2, 0], gate: { k: 1, n: 3 },
    playerModel: "claude-opus-5-6", judgeModel: "claude-sonnet-5-5", report: "data/judge-runs/a.json",
  };

  it("is empty when it is not there, and is started by the first Batch", () => {
    expect(data.batches.path).toBe(join(dir, "batches.json"));
    expect(data.batches.read()).toEqual({ seeds: {} });

    data.batches.add([{ seedWord: "trick", entry: passed }]);

    expect(data.batches.read()).toEqual({ seeds: { trick: [passed] } });
  });

  it("comes back the same from a Batch that adds nothing: the committed file", () => {
    writeFileSync(join(dir, "batches.json"), committed("batches.json"));
    data.batches.add([]);
    expect(onDisk()).toBe(committed("batches.json"));
  });

  it("gains a line for each new result, and keeps every line it had", () => {
    data.batches.add([{ seedWord: "trick", entry: { ...passed, trust: "fail", soundedBy: "hand" } as BatchEntry }, { seedWord: "bed", entry: passed }]);
    const before = onDisk().split("\n");

    const later: BatchEntry = { ...passed, date: "2027-01-05", report: "data/judge-runs/b.json" };
    data.batches.add([{ seedWord: "trick", entry: later }]);

    const after = onDisk().split("\n");
    expect(after.filter((line) => !before.includes(line))).toHaveLength(2); // the new line, and the comma before it
    expect(data.batches.read().seeds).toEqual({
      bed: [passed],
      trick: [{ ...passed, trust: "fail", soundedBy: "hand" }, later],
    });
  });

  it("is an error, and is left alone, when it does not read", () => {
    writeFileSync(join(dir, "batches.json"), '{"seeds": {"trick": [{"date": "2026-10-30"}]}}');
    expect(() => data.batches.add([{ seedWord: "bed", entry: passed }])).toThrow(/trick/);
    expect(onDisk()).toBe('{"seeds": {"trick": [{"date": "2026-10-30"}]}}');
  });
});
