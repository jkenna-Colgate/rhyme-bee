import { describe, expect, it } from "vitest";
import { serialiseDemotion, type Demotion } from "../../../src/demotions.ts";
import { MAX_DEMOTION_BODY_BYTES, demotionWriteRequest } from "../editorDemotionRequest.ts";
import { editorDemotionSpec } from "../editorDemotionPlugin.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call } from "./routeCall.ts";

function endpoint(options: { file?: string; append?: (demotion: Demotion) => void } = {}) {
  const written: Demotion[] = [];
  let text = options.file ?? "";
  const handler = editorMiddleware(
    editorDemotionSpec({
      demotions: () => text,
      append:
        options.append ??
        ((demotion) => {
          written.push(demotion);
          text += serialiseDemotion(demotion);
        }),
    }),
  );
  return { handler, written };
}

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

describe("reading the demotion list", () => {
  it("answers with every entry the file holds", async () => {
    const { handler } = endpoint({
      file: "# names the word list wrongly calls words\nheinz proper-noun  # H. J. Heinz\nlbs not-a-known-word\n",
    });
    const answered = await call(handler);

    expect(answered.status).toBe(200);
    expect(answered.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(answered.body)).toEqual({
      standing: [
        { word: "heinz", reason: "proper-noun" },
        { word: "lbs", reason: "not-a-known-word" },
      ],
    });
  });

  it("answers a file that is not there as no demotions at all", async () => {
    const { handler } = endpoint();

    expect(JSON.parse((await call(handler)).body)).toEqual({ standing: [] });
  });
});

describe("writing a demotion", () => {
  it("appends the word with the reason the editor chose", async () => {
    const { handler, written } = endpoint();
    const answered = await call(handler, post({ word: "kate", reason: "proper-noun" }));

    expect(answered.status).toBe(200);
    expect(written).toEqual([{ word: "kate", reason: "proper-noun" }]);
  });

  it("writes the other reason as the other reason, never a default", async () => {
    const { handler, written } = endpoint();
    await call(handler, post({ word: "lbs", reason: "not-a-known-word" }));

    expect(written).toEqual([{ word: "lbs", reason: "not-a-known-word" }]);
  });

  it("answers with the refreshed state, so the screen's list is the file's", async () => {
    const { handler } = endpoint({ file: "heinz proper-noun\n" });
    const answered = await call(handler, post({ word: "kate", reason: "proper-noun" }));

    expect(JSON.parse(answered.body)).toEqual({
      state: {
        standing: [
          { word: "heinz", reason: "proper-noun" },
          { word: "kate", reason: "proper-noun" },
        ],
      },
      appended: { word: "kate", reason: "proper-noun" },
    });
  });

  it("normalises the word the way the file's own parser does", async () => {
    const { handler, written } = endpoint();
    await call(handler, post({ word: "  Kate  ", reason: "proper-noun" }));

    expect(written).toEqual([{ word: "kate", reason: "proper-noun" }]);
  });
});

describe("what the endpoint refuses, and writes nothing for", () => {
  it("answers anything but GET or POST with this route's own refusal", async () => {
    const { handler, written } = endpoint();
    for (const method of ["PUT", "DELETE", "PATCH"]) {
      const answered = await call(handler, {
        ...post({ word: "kate", reason: "proper-noun" }),
        method,
      });

      expect(answered.status).toBe(405);
      expect(answered.headers["Allow"]).toBe("GET, POST");
      expect(JSON.parse(answered.body)).toEqual({
        error: "Read the demotion list with GET, record a demotion with POST.",
      });
      expect(answered.nexted).toBe(false);
    }
    expect(written).toEqual([]);
  });

  it("offers no verb that removes an entry", async () => {
    const { handler, written } = endpoint({ file: "kate proper-noun\n" });
    const answered = await call(handler, { method: "DELETE", body: JSON.stringify({ word: "kate" }) });

    expect(answered.status).toBe(405);
    expect(written).toEqual([]);
  });

  it("writes nothing for a body the cap refused", async () => {
    const { handler, written } = endpoint();
    const answered = await call(handler, {
      method: "POST",
      body: "x".repeat(MAX_DEMOTION_BODY_BYTES + 1),
    });

    expect(answered.status).toBe(413);
    expect(written).toEqual([]);
  });

  it("refuses a body that is not a demotion, and names what was wrong", async () => {
    const { handler, written } = endpoint();
    const bodies: [string, RegExp][] = [
      ["not json at all", /demotion/i],
      [JSON.stringify({ reason: "proper-noun" }), /word/i],
      [JSON.stringify({ word: "", reason: "proper-noun" }), /word/i],
      [JSON.stringify({ word: "Kate!", reason: "proper-noun" }), /word/i],
      [JSON.stringify({ word: "kate" }), /reason/i],
      [JSON.stringify({ word: "kate", reason: "bonus" }), /reason/i],
      [JSON.stringify({ word: "kate", reason: "junk" }), /reason/i],
    ];
    for (const [body, expected] of bodies) {
      const answered = await call(handler, { method: "POST", body });

      expect(answered.status).toBe(400);
      expect(JSON.parse(answered.body).error).toMatch(expected);
    }
    expect(written).toEqual([]);
  });

  it("refuses a word the file already demotes rather than writing it twice", async () => {
    const { handler, written } = endpoint({ file: "kate proper-noun\n" });
    const answered = await call(handler, post({ word: "kate", reason: "not-a-known-word" }));

    expect(answered.status).toBe(409);
    expect(JSON.parse(answered.body).error).toBe(
      "kate is already demoted, as proper-noun. Reversing a demotion is a hand edit of data/demotions.txt.",
    );
    expect(written).toEqual([]);
  });

  it("relays a file it could not write to, rather than reporting success", async () => {
    const { handler } = endpoint({
      append: () => {
        throw new Error("EACCES: permission denied, open '/repo/data/demotions.txt'");
      },
    });
    const answered = await call(handler, post({ word: "kate", reason: "proper-noun" }));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toContain("EACCES");
  });

  it("relays an unreadable demotion list rather than reading it as empty", async () => {
    const { handler, written } = endpoint({ file: "heinz\n" });
    const answered = await call(handler, post({ word: "kate", reason: "proper-noun" }));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toMatch(/heinz/);
    expect(written).toEqual([]);
  });
});

describe("what counts as a demotion", () => {
  it("takes the two reasons and nothing else", () => {
    for (const reason of ["proper-noun", "not-a-known-word"]) {
      expect(demotionWriteRequest(JSON.stringify({ word: "kate", reason }))).toEqual({
        ok: true,
        word: "kate",
        reason,
      });
    }
    expect(demotionWriteRequest(JSON.stringify({ word: "kate", reason: "name" })).ok).toBe(false);
  });
});
