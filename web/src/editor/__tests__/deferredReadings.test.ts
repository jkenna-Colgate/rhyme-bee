import { describe, expect, it } from "vitest";
import type { CandidateQueueReadout } from "../../../../scripts/editor/editorCandidates.ts";
import type { DeferredRecord, ReadDeferral } from "../../../../scripts/editor/editorDeferred.ts";
import { deferredReadings, isDeferralOutstanding, proposalFor } from "../deferredReadings.ts";

const DOCKED = "AA K T";
/** A reading that misses `AA K T`. */
const MISSES: string[] = ["Z", "AO1", "R", "P"];

function record(word: string, over: Partial<DeferredRecord> = {}): DeferredRecord {
  return {
    word,
    rhymeKey: DOCKED,
    reason: "agent-unavailable",
    proposed: null,
    timestamp: "2026-08-12T21:00:00.000Z",
    ...over,
  };
}

const UNREACHED: ReadDeferral = {
  word: "zorp",
  rhymeKey: DOCKED,
  record: record("zorp"),
  state: "unreached",
};

const PROPOSED: ReadDeferral = {
  word: "zorp",
  rhymeKey: DOCKED,
  record: record("zorp", { reason: "agent-reading-failed-verification", proposed: MISSES }),
  state: "proposed",
  proposed: MISSES,
};

const ANSWERED: ReadDeferral = {
  word: "docked",
  rhymeKey: DOCKED,
  record: record("docked"),
  state: "answered",
  readings: [{ phonemes: ["D", "AA1", "K", "T"], key: DOCKED }],
};

const QUEUE: CandidateQueueReadout = {
  total: 0,
  outstanding: 0,
  newest: null,
  groups: [],
  unconfirmedRhymes: [],
  deferred: { entries: [UNREACHED, PROPOSED, ANSWERED], outstanding: 2 },
};

describe("the second section's selection", () => {
  it("answers a queue that has not loaded with an empty section", () => {
    expect(deferredReadings(null)).toEqual({ entries: [], outstanding: 0 });
  });

  it("leaves the answered deferral out of what still wants the editor", () => {
    const section = deferredReadings(QUEUE);
    const wanting = section.entries.filter(isDeferralOutstanding);

    expect(wanting).toEqual([UNREACHED, PROPOSED]);
    expect(wanting).toHaveLength(section.outstanding);
    expect(section.entries.filter((d) => !isDeferralOutstanding(d))).toEqual([ANSWERED]);
  });
});

describe("the proposal an approve card is drawn over", () => {
  it("turns a refused reading into the proposal #180's card approves", () => {
    const proposal = proposalFor(PROPOSED);

    expect(proposal).not.toBeNull();
    expect(proposal!.outcome).toBe("proposed");
    expect(proposal!.word).toBe("zorp");
    expect(proposal!.target).toBe(DOCKED);
    expect(proposal!.key).toBe("AO R P");
    expect(proposal!.respelling).not.toBe("");
  });

  it("reports that the reading does not reach the key it was aimed at", () => {
    expect(proposalFor(PROPOSED)!.reaches).toBe(false);
  });

  it("offers the card no existing reading to join to", () => {
    expect(proposalFor(PROPOSED)!.current).toEqual([]);
  });

  it("has no proposal for a word the agent was never reached about", () => {
    expect(proposalFor(UNREACHED)).toBeNull();
  });

  it("has no proposal for a deferral the engine has already answered", () => {
    expect(proposalFor(ANSWERED)).toBeNull();
  });
});
