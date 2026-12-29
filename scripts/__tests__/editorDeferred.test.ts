import { describe, expect, it } from "vitest";
import { makeTestData } from "../../src/__fixtures__/index.ts";
import type { Pronunciation } from "../../src/phonology.ts";
import { evidenceContextFrom, type EvidenceContext } from "../../src/supplementEvidence.ts";
import {
  parseDeferredReadings,
  readDeferredSection,
  type DeferredRecord,
} from "../editorDeferred.ts";

/** `docked`'s key in the fixture. */
const DOCKED = "AA K T";
const ATE = "EY T";

interface Extra {
  pronunciations?: [string, Pronunciation[]][];
  words?: string[];
}

function contextFor(extra: Extra = {}): EvidenceContext {
  const raw = makeTestData();
  for (const [word, prons] of extra.pronunciations ?? []) raw.pronunciations.set(word, prons);
  for (const word of extra.words ?? []) raw.words.add(word);
  return evidenceContextFrom({
    pronunciations: raw.pronunciations,
    words: raw.words,
    names: raw.names,
  });
}

function record(over: Partial<DeferredRecord> = {}): DeferredRecord {
  return {
    word: "zorp",
    rhymeKey: DOCKED,
    reason: "agent-unavailable",
    proposed: null,
    timestamp: "2026-08-12T21:00:00.000Z",
    ...over,
  };
}

function line(fields: Record<string, unknown>): string {
  return JSON.stringify(fields);
}

describe("the deferred file's format", () => {
  it("reads back a word the agent could not be reached for", () => {
    const parsed = parseDeferredReadings(
      line({
        word: "zorp",
        rhymeKey: DOCKED,
        reason: "agent-unavailable",
        proposed: null,
        timestamp: "2026-08-12T21:00:00.000Z",
      }) + "\n",
    );

    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.word).toBe("zorp");
    expect(parsed[0]!.reason).toBe("agent-unavailable");
    expect(parsed[0]!.proposed).toBeNull();
  });

  it("carries the reading a proposal was refused for, so it can be judged later", () => {
    const parsed = parseDeferredReadings(
      line({
        word: "zorp",
        rhymeKey: DOCKED,
        reason: "agent-reading-failed-verification",
        proposed: ["Z", "AO1", "R", "P"],
        timestamp: "2026-08-12T21:00:00.000Z",
      }),
    );

    expect(parsed[0]!.proposed).toEqual(["Z", "AO1", "R", "P"]);
  });

  // The older lines in the file have no `proposed` field.
  it("reads a line with no reading on it as one with nothing proposed", () => {
    const parsed = parseDeferredReadings(
      line({
        word: "zorp",
        rhymeKey: DOCKED,
        reason: "agent-reading-failed-verification",
        timestamp: "2026-08-12T21:00:00.000Z",
      }),
    );

    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.proposed).toBeNull();
  });

  it("drops a line that will not read, keeping the records either side of it", () => {
    const parsed = parseDeferredReadings(
      [
        line({ ...record(), word: "first" }),
        "{not json at all",
        "",
        line({ ...record(), word: "second" }),
      ].join("\n"),
    );

    expect(parsed.map((r) => r.word)).toEqual(["first", "second"]);
  });

  it("drops a line that reads but is not a deferral", () => {
    const parsed = parseDeferredReadings(
      [
        line({ ...record(), rhymeKey: "aa k t" }),
        line({ ...record(), reason: "the-agent-was-rude" }),
        line({ ...record(), word: "" }),
        line({ ...record(), timestamp: undefined }),
        "[]",
      ].join("\n"),
    );

    expect(parsed).toEqual([]);
  });

  it("keeps a record whose proposed reading is not ARPABET, without the reading", () => {
    const parsed = parseDeferredReadings(
      line({
        ...record(),
        reason: "agent-reading-failed-verification",
        proposed: ["Z", 7, "zorp"],
      }),
    );

    expect(parsed).toHaveLength(1);
    expect(parsed[0]!.proposed).toBeNull();
  });

  it("refuses a reading whose tokens are not the shape the add path writes", () => {
    const refused = [
      ["Z", "AORP1", "R", "P"],
      ["Z", "ao1", "R", "P"],
      ["Z AO1 R P"],
    ];

    for (const proposed of refused) {
      const parsed = parseDeferredReadings(
        line({ ...record(), reason: "agent-reading-failed-verification", proposed }),
      );

      expect(parsed).toHaveLength(1);
      expect(parsed[0]!.proposed).toBeNull();
    }
  });

  it("answers an empty file with no records", () => {
    expect(parseDeferredReadings("")).toEqual([]);
    expect(parseDeferredReadings("\n\n")).toEqual([]);
  });
});

describe("the deferred section", () => {
  it("offers a word the agent was not reached for as outstanding, with nothing to judge", () => {
    const section = readDeferredSection([record()], contextFor());

    expect(section.entries).toHaveLength(1);
    expect(section.entries[0]!.state).toBe("unreached");
    expect(section.outstanding).toBe(1);
  });

  it("offers a refused reading as a proposal, carrying the reading itself", () => {
    const proposed: Pronunciation = ["Z", "AO1", "R", "P"];
    const section = readDeferredSection(
      [record({ reason: "agent-reading-failed-verification", proposed })],
      contextFor(),
    );

    const [entry] = section.entries;
    expect(entry!.state === "proposed" && entry!.proposed).toEqual(proposed);
    expect(section.outstanding).toBe(1);
  });

  it("has nothing to judge when a refused reading was never recorded", () => {
    const section = readDeferredSection(
      [record({ reason: "agent-reading-failed-verification", proposed: null })],
      contextFor(),
    );

    expect(section.entries[0]!.state).toBe("unreached");
  });

  it("answers a deferral whose word the engine reads now, with no ruling on it", () => {
    const section = readDeferredSection([record({ word: "docked" })], contextFor());

    const [entry] = section.entries;
    expect(entry!.state).toBe("answered");
    expect(entry!.state === "answered" && entry!.readings.map((r) => r.key)).toEqual([DOCKED]);
    expect(section.outstanding).toBe(0);
  });

  it("answers a deferral whose reading now misses the key it was aimed at", () => {
    const section = readDeferredSection([record({ word: "eight" })], contextFor());

    expect(section.entries[0]!.state).toBe("answered");
    expect(section.outstanding).toBe(0);
  });

  it("shows one entry per word and Rhyme Key, and the later line wins", () => {
    const section = readDeferredSection(
      [
        record({ reason: "agent-unavailable", timestamp: "2026-08-11T09:00:00.000Z" }),
        record({
          reason: "agent-reading-failed-verification",
          proposed: ["Z", "AO1", "R", "P"],
          timestamp: "2026-08-12T21:00:00.000Z",
        }),
      ],
      contextFor(),
    );

    expect(section.entries).toHaveLength(1);
    expect(section.entries[0]!.state).toBe("proposed");
    expect(section.entries[0]!.record.timestamp).toBe("2026-08-12T21:00:00.000Z");
  });

  it("takes two lines differing only in case as one ask", () => {
    const section = readDeferredSection(
      [
        record({ word: "Zorp", timestamp: "2026-08-11T09:00:00.000Z" }),
        record({
          word: "zorp",
          reason: "agent-reading-failed-verification",
          proposed: ["Z", "AO1", "R", "P"],
          timestamp: "2026-08-12T21:00:00.000Z",
        }),
      ],
      contextFor(),
    );

    expect(section.entries).toHaveLength(1);
    expect(section.entries[0]!.word).toBe("zorp");
    expect(section.entries[0]!.state).toBe("proposed");
    expect(section.outstanding).toBe(1);
  });

  it("keeps one word deferred against two Rhyme Keys as two asks", () => {
    const section = readDeferredSection(
      [record({ rhymeKey: DOCKED }), record({ rhymeKey: ATE })],
      contextFor(),
    );

    expect(section.entries.map((e) => e.rhymeKey)).toEqual([DOCKED, ATE]);
    expect(section.outstanding).toBe(2);
  });

  it("answers an empty file with an empty section rather than a failure", () => {
    expect(readDeferredSection([], contextFor())).toEqual({ entries: [], outstanding: 0 });
  });
});
