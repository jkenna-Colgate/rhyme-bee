import { describe, expect, it } from "vitest";
import { makeTestIndex, makeTestData } from "../../../../src/__fixtures__/index.ts";
import { rhymeKeyOf } from "../../../../src/phonology.ts";
import { respell } from "../../../../src/respelling.ts";
import {
  MAX_REPORT_BYTES,
  MAX_RESPELLING_LENGTH,
  MAX_RHYME_KEY_LENGTH,
  MAX_WORD_LENGTH,
  candidateFromReport,
  serialiseCandidate,
} from "../../../../src/supplementCandidate.ts";
import { evidenceContextFrom, gatherEvidence } from "../../../../src/supplementEvidence.ts";
import {
  disagreementKey,
  disagreementReport,
  failureFor,
} from "../disagreement.ts";

const SEED = "ate";
const SEED_KEY = "EY T";

/** The fixture's own CMUdict reads this on `EY T S`. */
const HELD_ELSEWHERE = "plates";

/** Two readings on two different keys, neither of them the day's. */
const TWO_READINGS: [string, string[][]] = [
  "bluebeard",
  [
    ["B", "L", "UW1", "B", "IH2", "R", "D"],
    ["B", "L", "UW1", "B", "ER0", "D"],
  ],
];

function readingsFor(word: string, extra?: [string, string[][]]) {
  const raw = makeTestData();
  if (extra) {
    raw.pronunciations.set(extra[0], extra[1]);
    raw.words.add(extra[0]);
  }
  const context = evidenceContextFrom({
    pronunciations: raw.pronunciations,
    words: raw.words,
    names: raw.names,
  });
  return gatherEvidence(word, SEED_KEY, context);
}

describe("the disagreement recorded for a word held on another key", () => {
  it("carries the word, the Seed Word, the Seed's Rhyme Key and the does-not-rhyme reason", () => {
    const evidence = readingsFor(HELD_ELSEWHERE);
    expect(evidence.direct.length).toBeGreaterThan(0);
    expect(evidence.rhymesDirectly).toBe(false);

    const report = disagreementReport(HELD_ELSEWHERE, evidence.direct, SEED, SEED_KEY);

    expect(report.word).toBe(HELD_ELSEWHERE);
    expect(report.seedWord).toBe(SEED);
    expect(report.seedRhymeKey).toBe(SEED_KEY);
    expect(report.reason).toBe("does-not-rhyme");
    expect(Object.keys(report).sort()).toEqual(
      ["engineRespelling", "reason", "seedRhymeKey", "seedWord", "word"],
    );
  });

  it("records the respelling the engine would have shown a player who submitted it", () => {
    const index = makeTestIndex();
    const verdict = index.adjudicate(index.pinSeed(SEED, SEED_KEY), HELD_ELSEWHERE);
    expect(verdict).toMatchObject({ outcome: "rejected", reason: "does-not-rhyme" });

    const report = disagreementReport(
      HELD_ELSEWHERE,
      readingsFor(HELD_ELSEWHERE).direct,
      SEED,
      SEED_KEY,
    );

    expect(report.engineRespelling).toBe(
      (verdict as { respelling?: string }).respelling,
    );
  });

  it("agrees with the engine on which reading is the used one, when there are two", () => {
    const [word, prons] = TWO_READINGS;
    const index = makeTestIndex({ pronunciations: [[word, prons]], words: [word] });
    const verdict = index.adjudicate(index.pinSeed(SEED, SEED_KEY), word);
    expect(verdict).toMatchObject({ outcome: "rejected", reason: "does-not-rhyme" });

    const evidence = readingsFor(word, TWO_READINGS);
    const report = disagreementReport(word, evidence.direct, SEED, SEED_KEY);

    expect(report.engineRespelling).toBe((verdict as { respelling?: string }).respelling);
    // The two readings do not respell alike, so the assertion above had a way to fail.
    expect(respell(evidence.direct[0]!.phonemes)).not.toBe(
      respell(evidence.direct[1]!.phonemes),
    );
  });

  it("records the first reading when the index holds more than one", () => {
    const [word] = TWO_READINGS;
    const evidence = readingsFor(word, TWO_READINGS);

    expect(evidence.direct).toHaveLength(2);
    expect(evidence.direct[0]!.key).not.toBe(evidence.direct[1]!.key);
    expect(evidence.rhymesDirectly).toBe(false);

    const report = disagreementReport(word, evidence.direct, SEED, SEED_KEY);

    expect(report.engineRespelling).toBe(respell(evidence.direct[0]!.phonemes));
    expect(rhymeKeyOf(evidence.direct[0]!.phonemes)).not.toBe(SEED_KEY);
  });

  it("returns a null respelling when there are no readings at all", () => {
    const report = disagreementReport("nothing", [], SEED, SEED_KEY);
    expect(report.engineRespelling).toBeNull();
  });
});

describe("the report the existing endpoint is sent", () => {
  it("is accepted, and lands all six fields of the Candidate", () => {
    const report = disagreementReport(
      HELD_ELSEWHERE,
      readingsFor(HELD_ELSEWHERE).direct,
      SEED,
      SEED_KEY,
    );
    const stamped = "2026-08-09T22:15:00.000Z";

    const outcome = candidateFromReport(report, stamped);

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.candidate).toEqual({
      word: HELD_ELSEWHERE,
      seedWord: SEED,
      seedRhymeKey: SEED_KEY,
      reason: "does-not-rhyme",
      engineRespelling: report.engineRespelling,
      timestamp: stamped,
    });
    expect(outcome.candidate.engineRespelling).not.toBeNull();
  });

  it("fits the endpoint's body cap at the longest word it would accept", () => {
    const long = "a".repeat(MAX_WORD_LENGTH);
    const report = {
      ...disagreementReport(long, [], long, "A".repeat(MAX_RHYME_KEY_LENGTH)),
      engineRespelling: "a".repeat(MAX_RESPELLING_LENGTH),
    };
    const body = JSON.stringify(report);

    expect(candidateFromReport(report, "2026-08-09T22:15:00.000Z").ok).toBe(true);
    expect(Buffer.byteLength(body, "utf8")).toBeLessThan(MAX_REPORT_BYTES);
  });

  it("serialises as one line of the same queue a player's Appeal reaches", () => {
    const outcome = candidateFromReport(
      disagreementReport(HELD_ELSEWHERE, readingsFor(HELD_ELSEWHERE).direct, SEED, SEED_KEY),
      "2026-08-09T22:15:00.000Z",
    );
    if (!outcome.ok) throw new Error(outcome.error);

    const line = serialiseCandidate(outcome.candidate);

    expect(line.endsWith("\n")).toBe(true);
    expect(JSON.parse(line.trim())).toEqual(outcome.candidate);
  });
});

describe("what makes one disagreement distinct from another", () => {
  it("keys on the Seed Word as well as the word", () => {
    const recorded = new Set([disagreementKey("bluebeard", "beard")]);

    expect(recorded.has(disagreementKey("bluebeard", "beard"))).toBe(true);
    expect(recorded.has(disagreementKey("bluebeard", "bust"))).toBe(false);
  });

  it("keeps two words on one Seed Word apart", () => {
    expect(disagreementKey("bluebeard", "beard")).not.toBe(disagreementKey("weird", "beard"));
  });

  it("cannot be made to collide by two pairs running into each other", () => {
    expect(disagreementKey("blue", "beardbust")).not.toBe(disagreementKey("bluebeard", "bust"));
    // A word with a space in it never comes back from the endpoint, so it never
    // reaches a key.
    const spaced = { ...disagreementReport("bluebeard", [], SEED, SEED_KEY), word: "blue beard" };
    expect(candidateFromReport(spaced, "2026-08-09T22:15:00.000Z").ok).toBe(false);
  });
});

describe("the failure sentence, and the Puzzle it belongs to", () => {
  const FAILED = { message: "The supplement-candidate endpoint answered 500.", seedWord: "beard" };

  it("shows over the readout it was posted from", () => {
    expect(failureFor(FAILED, "beard")).toBe(FAILED.message);
  });

  it("is silent over a readout about another Seed Word", () => {
    expect(failureFor(FAILED, "bust")).toBeNull();
  });

  it("is silent when there is no failure, and when there is no Puzzle to compare", () => {
    expect(failureFor(null, "beard")).toBeNull();
    expect(failureFor(FAILED, null)).toBeNull();
  });
});
