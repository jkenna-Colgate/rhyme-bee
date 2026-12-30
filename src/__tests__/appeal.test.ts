import { describe, expect, it } from "vitest";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { appealReport } from "../appeal.ts";
import { candidateFromReport } from "../supplementCandidate.ts";
import { serialiseUnconfirmedRhyme } from "../unconfirmedRhymes.ts";
import type { AppealedVerdict } from "../verdict.ts";

const TIMESTAMP = "2026-10-27T12:00:00.000Z";

const index = makeTestIndex({
  pronunciations: [
    ["trick", [["T", "R", "IH1", "K"]]],
    ["magic", [["M", "AE1", "JH", "IH0", "K"]]],
  ],
  words: ["trick", "magic"],
  unconfirmedRhymes: serialiseUnconfirmedRhyme({
    word: "hat",
    rhymeKey: "EY T",
    writer: "judge:test-model",
    ruling: "overrule",
    confidence: "high",
  }),
});

function reportOn(seedWord: string, word: string, alreadySubmitted: string[] = []) {
  const seed = index.pinSeed(seedWord);
  return appealReport(seed, word, index.adjudicate(seed, word, new Set(alreadySubmitted)));
}

/** What the player typed, and the report as it is sent. Exhaustive by type, so a new verdict needs a case here. */
const APPEALS: Record<
  Exclude<AppealedVerdict, "malformed">,
  { seed: string; word: string; alreadySubmitted?: string[]; sent: string }
> = {
  "does-not-rhyme": {
    seed: "ate",
    word: "bed",
    sent: '{"word":"bed","seedWord":"ate","seedRhymeKey":"EY T","reason":"does-not-rhyme","engineRespelling":"BEH-d"}',
  },
  "is-the-seed-word": {
    seed: "ate",
    word: "ate",
    sent: '{"word":"ate","seedWord":"ate","seedRhymeKey":"EY T","reason":"is-the-seed-word","engineRespelling":null}',
  },
  "already-submitted": {
    seed: "ate",
    word: "late",
    alreadySubmitted: ["late"],
    sent: '{"word":"late","seedWord":"ate","seedRhymeKey":"EY T","reason":"already-submitted","engineRespelling":null}',
  },
  "proper-noun": {
    seed: "ate",
    word: "Kate",
    sent: '{"word":"Kate","seedWord":"ate","seedRhymeKey":"EY T","reason":"proper-noun","engineRespelling":null}',
  },
  "not-a-known-word": {
    seed: "ate",
    word: "grates",
    sent: '{"word":"grates","seedWord":"ate","seedRhymeKey":"EY T","reason":"not-a-known-word","engineRespelling":null}',
  },
  bonus: {
    seed: "ate",
    word: "sate",
    sent: '{"word":"sate","seedWord":"ate","seedRhymeKey":"EY T","reason":"bonus","engineRespelling":"SAY-t"}',
  },
  weak: {
    seed: "trick",
    word: "magic",
    sent: '{"word":"magic","seedWord":"trick","seedRhymeKey":"IH K","reason":"weak","engineRespelling":null}',
  },
  unconfirmed: {
    seed: "ate",
    word: "hat",
    sent: '{"word":"hat","seedWord":"ate","seedRhymeKey":"EY T","reason":"unconfirmed","engineRespelling":null}',
  },
};

describe("the report an Appeal sends", () => {
  it.each(Object.entries(APPEALS))("carries the verdict %s, and the validator takes it whole", (_, appeal) => {
    const report = reportOn(appeal.seed, appeal.word, appeal.alreadySubmitted);

    expect(JSON.stringify(report)).toBe(appeal.sent);
    expect(candidateFromReport(report, TIMESTAMP)).toEqual({
      ok: true,
      candidate: { ...JSON.parse(appeal.sent), word: appeal.word.toLowerCase(), timestamp: TIMESTAMP },
    });
  });

  it("is built for a malformed Submission, and the validator refuses it for its word alone", () => {
    const report = reportOn("ate", "air burst");

    expect(JSON.stringify(report)).toBe(
      '{"word":"air burst","seedWord":"ate","seedRhymeKey":"EY T","reason":"malformed","engineRespelling":null}',
    );
    expect(candidateFromReport(report, TIMESTAMP)).toEqual({ ok: false, error: "A word is letters only." });
    expect(candidateFromReport({ ...report, word: "airburst" }, TIMESTAMP).ok).toBe(true);
  });

  it("is not built for an Answer, and the validator refuses one", () => {
    expect(reportOn("ate", "late")).toBeNull();

    const report = { word: "late", seedWord: "ate", seedRhymeKey: "EY T", reason: "answer" };
    expect(candidateFromReport(report, TIMESTAMP).ok).toBe(false);
  });
});
