import { describe, expect, it } from "vitest";
import { isOutstanding, type ReadCandidate } from "../../scripts/editor/editorCandidates.ts";
import { DEMOTION_REASONS } from "../../src/demotions.ts";
import type { SupplementCandidate } from "../../src/supplementCandidate.ts";
import {
  DECLINE_CHOICES,
  DECLINE_CONSEQUENCE,
  DECLINE_LABEL,
  declineWrites,
  isDemotionDecline,
} from "../src/editor/decline.ts";
import { offersAdd } from "../src/editor/dayCandidates.ts";

const RECORD: SupplementCandidate = {
  word: "frocked",
  seedWord: "docked",
  seedRhymeKey: "AA K T",
  reason: "not-a-known-word",
  engineRespelling: null,
  timestamp: "2026-07-02T10:00:00.000Z",
};

function candidate(state: ReadCandidate["state"]): ReadCandidate {
  const identity = { word: RECORD.word, candidate: RECORD, judged: null };
  switch (state) {
    case "resolved":
      return { ...identity, state, readings: [] };
    case "declined":
      return { ...identity, state };
    case "needs-tier":
      return { ...identity, state, readings: [] };
    case "is-a-name":
      return { ...identity, state };
    case "suggested-demotion":
      return { ...identity, state, reason: "not-a-known-word" };
    case "unconfirmed-rhyme":
      return {
        ...identity,
        state,
        listed: {
          line: { word: RECORD.word, rhymeKey: RECORD.seedRhymeKey, writer: "judge:test", ruling: "missing-reading", confidence: "medium" },
          judged: null,
          readings: [],
          proposal: null,
        },
      };
    case "needs-correction":
      return { ...identity, state, readings: [] };
    case "addable":
      return { ...identity, state, readings: [], relatives: [], composed: null };
  }
}

describe("the three rulings the gesture offers", () => {
  it("offers exactly the two demotion reasons plus the engine's own", () => {
    expect(DECLINE_CHOICES).toEqual([...DEMOTION_REASONS, "reason-is-correct"]);
  });

  it("sends a Proper Noun and junk to the demotion list, and nothing else there", () => {
    expect(declineWrites("proper-noun")).toBe("demotion");
    expect(declineWrites("not-a-known-word")).toBe("demotion");
    expect(isDemotionDecline("proper-noun")).toBe(true);
    expect(isDemotionDecline("not-a-known-word")).toBe(true);
  });

  it("sends only the already-correct reason to the Declines file", () => {
    expect(declineWrites("reason-is-correct")).toBe("decline");
    expect(isDemotionDecline("reason-is-correct")).toBe(false);
    expect(DECLINE_CHOICES.filter((c) => declineWrites(c) === "decline")).toEqual([
      "reason-is-correct",
    ]);
  });

  it("names every choice for the editor rather than showing the union's spelling", () => {
    for (const choice of DECLINE_CHOICES) {
      expect(DECLINE_LABEL[choice].length).toBeGreaterThan(0);
      expect(DECLINE_LABEL[choice]).not.toBe(choice);
    }
  });
});

describe("what the editor is told before taking a ruling", () => {
  it("says a Proper Noun decline takes the word's wordhood on every day", () => {
    expect(DECLINE_CONSEQUENCE["proper-noun"]).toContain("every day");
    expect(DECLINE_CONSEQUENCE["proper-noun"]).toContain("data/demotions.txt");
  });

  it("says the Proper Noun decline leaves the Candidate on the queue", () => {
    expect(DECLINE_CONSEQUENCE["proper-noun"]).toContain("stays on the queue");
  });

  it("says the same of the junk decline, which reaches the same file", () => {
    expect(DECLINE_CONSEQUENCE["not-a-known-word"]).toContain("every day");
    expect(DECLINE_CONSEQUENCE["not-a-known-word"]).toContain("data/demotions.txt");
  });

  it("says the already-correct decline writes the Declines file and nothing else", () => {
    expect(DECLINE_CONSEQUENCE["reason-is-correct"]).toContain("data/declines.txt");
    expect(DECLINE_CONSEQUENCE["reason-is-correct"]).not.toContain("data/demotions.txt");
    expect(DECLINE_CONSEQUENCE["reason-is-correct"]).toContain("No verdict changes");
  });

  it("has a consequence for every choice, so none is taken blind", () => {
    for (const choice of DECLINE_CHOICES) {
      expect(DECLINE_CONSEQUENCE[choice].length).toBeGreaterThan(0);
    }
  });
});

describe("which acts a Candidate's state offers", () => {
  it("offers the one-gesture add to an addable Candidate", () => {
    expect(offersAdd(candidate("addable"))).toBe(true);
  });

  it("offers no add where the engine already holds a reading", () => {
    expect(offersAdd(candidate("needs-correction"))).toBe(false);
    expect(offersAdd(candidate("resolved"))).toBe(false);
    expect(offersAdd(candidate("is-a-name"))).toBe(false);
    expect(offersAdd(candidate("declined"))).toBe(false);
  });

  it("offers no Candidate add on a listed pair, whose confirm is the line's own", () => {
    expect(offersAdd(candidate("unconfirmed-rhyme"))).toBe(false);
  });

  it("offers the Decline to every Candidate that still wants a ruling", () => {
    expect(isOutstanding(candidate("addable"))).toBe(true);
    expect(isOutstanding(candidate("needs-correction"))).toBe(true);
    expect(isOutstanding(candidate("is-a-name"))).toBe(true);
    expect(isOutstanding(candidate("unconfirmed-rhyme"))).toBe(true);
  });

  it("offers nothing to a Candidate already settled", () => {
    for (const state of ["resolved", "declined"] as const) {
      expect(isOutstanding(candidate(state))).toBe(false);
      expect(offersAdd(candidate(state))).toBe(false);
    }
  });
});
