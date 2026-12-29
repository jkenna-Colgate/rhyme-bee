import { describe, expect, it } from "vitest";
import {
  MAX_QUEUED_WORDS,
  aimClash,
  aimHeldFor,
  queueAdd,
  unqueueAdd,
} from "../src/editor/add.ts";

function queueAll(words: string[]): string[] {
  let queue: string[] = [];
  for (const word of words) {
    const asked = queueAdd(queue, word);
    if (!asked.ok) throw new Error(`${word} was refused: ${asked.error}`);
    queue = asked.queue;
  }
  return queue;
}

describe("queueing a word", () => {
  it("keeps the words in the order they were typed", () => {
    expect(queueAll(["candleholder", "abstract", "bust"])).toEqual([
      "candleholder",
      "abstract",
      "bust",
    ]);
  });

  it("normalises the way the endpoint and the file's parsers do", () => {
    expect(queueAll(["  CandleHolder  "])).toEqual(["candleholder"]);
  });

  it("leaves the standing queue untouched when it refuses", () => {
    const queue = queueAll(["bust"]);
    const asked = queueAdd(queue, "bust");

    expect(asked.ok).toBe(false);
    expect(queue).toEqual(["bust"]);
  });

  it("refuses a word already queued rather than judging it twice", () => {
    const asked = queueAdd(queueAll(["bust"]), "BUST");

    expect(asked).toEqual({ ok: false, error: "bust is already queued." });
  });

  it("refuses anything that is not a word, in letters", () => {
    for (const typed of ["", "   ", "counter-thrust", "bust!", "b2st", "two words"]) {
      expect(queueAdd([], typed).ok).toBe(false);
    }
  });

  it("refuses the word past the cap, and says what to do instead", () => {
    const full = queueAll(Array.from({ length: MAX_QUEUED_WORDS }, (_, n) => "w" + "a".repeat(n + 1)));
    expect(full).toHaveLength(MAX_QUEUED_WORDS);

    const asked = queueAdd(full, "onemore");
    expect(asked.ok).toBe(false);
    expect(asked.ok === false && asked.error).toMatch(/Submit these/);
  });
});

describe("taking a word back out", () => {
  it("removes the word by name and keeps the rest in order", () => {
    expect(unqueueAdd(queueAll(["candleholder", "abstract", "bust"]), "abstract")).toEqual([
      "candleholder",
      "bust",
    ]);
  });

  it("leaves a queue that never held the word alone", () => {
    expect(unqueueAdd(queueAll(["bust"]), "abstract")).toEqual(["bust"]);
  });
});

describe("what a queue is aimed at", () => {
  const monday = { kind: "day", date: "2026-08-10" } as const;
  const tuesday = { kind: "day", date: "2026-08-11" } as const;
  const docked = { kind: "key", rhymeKey: "AA K T" } as const;

  it("refuses a word typed against another day, and names the day to go back to", () => {
    const clash = aimClash(monday, tuesday);
    expect(clash).not.toBeNull();
    expect(clash).toContain(monday.date);
  });

  it("takes a word typed against the day the queue is already aimed at", () => {
    expect(aimClash(monday, monday)).toBeNull();
  });

  it("takes anything when the queue is aimed at nothing", () => {
    expect(aimClash(null, tuesday)).toBeNull();
    expect(aimClash(null, docked)).toBeNull();
  });

  it("refuses a typed word against a queue raised from the Candidate Queue", () => {
    const clash = aimClash(docked, monday);
    expect(clash).not.toBeNull();
    expect(clash).toContain(docked.rhymeKey);
  });

  it("takes a second Candidate on the same Rhyme Key", () => {
    expect(aimClash(docked, { kind: "key", rhymeKey: "AA K T" })).toBeNull();
    expect(aimClash(docked, { kind: "key", rhymeKey: "AA K" })).not.toBeNull();
  });
});

describe("when a queue may be submitted", () => {
  const monday = "2026-08-10";
  const tuesday = "2026-08-11";

  it("holds a day-aimed queue on any other day, and names the day to go back to", () => {
    const held = aimHeldFor({ kind: "day", date: monday }, tuesday);
    expect(held).not.toBeNull();
    expect(held).toContain(monday);
  });

  it("lets a day-aimed queue act on the day it was typed against", () => {
    expect(aimHeldFor({ kind: "day", date: monday }, monday)).toBeNull();
  });

  it("holds nothing when the queue is aimed at nothing", () => {
    expect(aimHeldFor(null, tuesday)).toBeNull();
  });

  it("holds a queue raised from the Candidate Queue on no day at all", () => {
    expect(aimHeldFor({ kind: "key", rhymeKey: "AA K T" }, monday)).toBeNull();
    expect(aimHeldFor({ kind: "key", rhymeKey: "AA K T" }, tuesday)).toBeNull();
  });
});
