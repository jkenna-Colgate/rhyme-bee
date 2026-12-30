import { describe, expect, it } from "vitest";
import { makeTestIndex } from "../__fixtures__/index.ts";
import { Session } from "../session.ts";
import { REJECTION_MESSAGE, type RejectionReason } from "../verdict.ts";

const index = makeTestIndex();

function findEveryAnswer(session: Session): Session {
  let current = session;
  for (const answer of session.puzzle.answers) {
    current = current.submit(answer.word).session;
  }
  return current;
}

describe("a Session names its own outcome", () => {
  it("reports a fresh Session as in progress", () => {
    expect(Session.start(index, "ate").outcome()).toBe("in-progress");
  });

  it("reports in progress while Answers remain", () => {
    const { session } = Session.start(index, "ate").submit("late");
    expect(session.progress().found).toBe(1);
    expect(session.outcome()).toBe("in-progress");
  });

  it("reports complete when the last Answer is found", () => {
    const finished = findEveryAnswer(Session.start(index, "ate"));
    expect(finished.progress().found).toBe(finished.progress().totalAnswers);
    expect(finished.outcome()).toBe("complete");
  });

  it("reports given up when the Reveal is taken with Answers missing", () => {
    const session = Session.start(index, "ate").submit("late").session;
    expect(session.end().outcome()).toBe("given-up");
  });

  it("stays complete when the Reveal is taken after finishing", () => {
    const finished = findEveryAnswer(Session.start(index, "ate"));
    expect(finished.end().outcome()).toBe("complete");
  });

  it("is unmoved by a Bonus Word found after the last Answer", () => {
    const finished = findEveryAnswer(Session.start(index, "ate"));
    const bonus = finished.puzzle.bonusWords[0];
    expect(bonus).toBeDefined();
    const after = finished.submit(bonus!.word).session;
    expect(after.foundBonus).toContain(bonus!.word);
    expect(after.outcome()).toBe("complete");
  });

  it("does not count a Bonus Word toward completion", () => {
    const session = Session.start(index, "ate");
    const bonus = session.puzzle.bonusWords[0]!;
    const after = session.submit(bonus.word).session;
    expect(after.foundBonus).toContain(bonus.word);
    expect(after.outcome()).toBe("in-progress");
  });

  it("reports a fresh Session for a different Puzzle as in progress", () => {
    findEveryAnswer(Session.start(index, "ate"));
    expect(Session.start(index, "bed").outcome()).toBe("in-progress");
  });
});

describe("one rejection-message table serves both clients", () => {
  const reasons: RejectionReason[] = [
    "is-the-seed-word",
    "already-submitted",
    "malformed",
    "not-a-known-word",
    "proper-noun",
    "does-not-rhyme",
  ];

  it("covers every rejection reason", () => {
    expect(Object.keys(REJECTION_MESSAGE).sort()).toEqual([...reasons].sort());
  });

  it.each(reasons)("says something a player can read for %j", (reason) => {
    const message = REJECTION_MESSAGE[reason];
    expect(message).toBeTruthy();
    expect(message).not.toContain("-");
  });

  it("claims no more than that a word is missing from the list, for a word that does not rhyme", () => {
    expect(REJECTION_MESSAGE["does-not-rhyme"]).toBe("not on our rhyme list");
  });

  it("has a message for every rejection the engine actually issues", () => {
    let session = Session.start(index, "ate");
    const issued: RejectionReason[] = [];
    for (const word of ["ate", "hat", "kate", "zzzz", "l8", "late", "late"]) {
      const submitted = session.submit(word);
      session = submitted.session;
      const { verdict } = submitted.result!;
      if (verdict.outcome === "rejected") issued.push(verdict.reason);
    }
    expect([...issued].sort()).toEqual([...reasons].sort());
    for (const reason of issued) expect(REJECTION_MESSAGE[reason]).toBeTruthy();
  });
});
