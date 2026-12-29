import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseDeclines } from "../../src/declines.ts";
import { editorDeclineSpec } from "../editorDeclinePlugin.ts";
import { MAX_DECLINE_BODY_BYTES, declineWriteRequest } from "../editorDeclineRequest.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call } from "./routeCall.ts";

let dir: string;
let path: string;
let unconfirmedPath: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "rhyme-bee-decline-route-"));
  path = join(dir, "declines.txt");
  unconfirmedPath = join(dir, "unconfirmed-rhymes.txt");
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** The route over a temp file, so nothing ever touches the repository's `data/`. */
function endpoint(file?: string) {
  if (file !== undefined) writeFileSync(path, file);
  return editorMiddleware(editorDeclineSpec({ declinesPath: path, unconfirmedPath }));
}

function onDisk() {
  return parseDeclines(readFileSync(path, "utf8"));
}

const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });

describe("writing a Decline", () => {
  it("appends the word and the Rhyme Key the Candidate was aimed at", async () => {
    const answered = await call(endpoint(), post({ word: "docked", rhymeKey: "AA K T" }));

    expect(answered.status).toBe(200);
    expect(answered.headers["Content-Type"]).toBe("application/json");
    expect(onDisk()).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("answers with the ruling it wrote, and no second copy of the file", async () => {
    const handler = endpoint("talked AA K T\n");
    const answered = await call(handler, post({ word: "docked", rhymeKey: "AA K T" }));

    expect(JSON.parse(answered.body)).toEqual({
      appended: { word: "docked", rhymeKey: "AA K T" },
      unlisted: false,
    });
  });

  it("takes the pair's Unconfirmed Rhyme off the list, and leaves the rest as written", async () => {
    const list = [
      "# a comment the list keeps",
      "clique judge:claude-sonnet-5-5 overrule high IH K",
      "clique judge:claude-sonnet-5-5 overrule high IY K",
      "hat judge:claude-sonnet-5-5 overrule high EY T",
      "",
    ].join("\n");
    writeFileSync(unconfirmedPath, list);
    const answered = await call(endpoint(), post({ word: "clique", rhymeKey: "IH K" }));

    expect(JSON.parse(answered.body).unlisted).toBe(true);
    expect(onDisk()).toEqual([{ word: "clique", rhymeKey: "IH K" }]);
    expect(readFileSync(unconfirmedPath, "utf8")).toBe(list.replace("clique judge:claude-sonnet-5-5 overrule high IH K\n", ""));
  });

  it("records one word's two Rhyme Keys as two rulings", async () => {
    const handler = endpoint();
    await call(handler, post({ word: "docked", rhymeKey: "AA K T" }));
    const answered = await call(handler, post({ word: "docked", rhymeKey: "AA K" }));

    expect(answered.status).toBe(200);
    expect(onDisk()).toEqual([
      { word: "docked", rhymeKey: "AA K T" },
      { word: "docked", rhymeKey: "AA K" },
    ]);
  });

  it("normalises the word the way the file's own parser does", async () => {
    await call(endpoint(), post({ word: "  Docked ", rhymeKey: "AA K T" }));

    expect(onDisk()).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("repairs a file whose last line lost its newline, rather than fusing", async () => {
    await call(endpoint("talked AA K T"), post({ word: "docked", rhymeKey: "AA K T" }));

    expect(onDisk()).toEqual([
      { word: "talked", rhymeKey: "AA K T" },
      { word: "docked", rhymeKey: "AA K T" },
    ]);
  });
});

describe("what the endpoint refuses, and writes nothing for", () => {
  const REFUSAL =
    "Record a Decline with POST. What is already declined is on the Candidate Queue readout.";

  it("answers anything but POST with this route's own refusal", async () => {
    for (const method of ["GET", "PUT", "DELETE", "PATCH"]) {
      const answered = await call(endpoint(), { method });

      expect(answered.status).toBe(405);
      expect(JSON.parse(answered.body)).toEqual({ error: REFUSAL });
      expect(answered.nexted).toBe(false);
    }
  });

  it("offers no verb that removes a ruling", async () => {
    const handler = endpoint("docked AA K T\n");
    const answered = await call(handler, { method: "DELETE" });

    expect(answered.status).toBe(405);
    expect(onDisk()).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("writes nothing for a body the cap refused", async () => {
    const handler = endpoint();
    const answered = await call(handler, {
      method: "POST",
      body: "x".repeat(MAX_DECLINE_BODY_BYTES + 1),
    });

    expect(answered.status).toBe(413);
    expect(() => readFileSync(path, "utf8")).toThrow();
  });

  it("refuses a body that is not a Decline, and names what was wrong", async () => {
    const cases: [unknown, string][] = [
      ["not json at all", "That request body is not a Decline."],
      [{ rhymeKey: "AA K T" }, "is not a word"],
      [{ word: "doc ked", rhymeKey: "AA K T" }, "is not a word"],
      [{ word: "docked" }, "is not a Rhyme Key"],
      [{ word: "docked", rhymeKey: "aa k t" }, "is not a Rhyme Key"],
      [{ word: "docked", rhymeKey: 42 }, "is not a Rhyme Key"],
    ];

    for (const [body, fragment] of cases) {
      const handler = endpoint();
      const answered = await call(handler, {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
      });

      expect(answered.status).toBe(400);
      expect(JSON.parse(answered.body).error).toContain(fragment);
      expect(() => readFileSync(path, "utf8")).toThrow();
    }
  });

  it("refuses a pair the file already holds rather than writing it twice", async () => {
    const handler = endpoint("docked AA K T\n");
    const answered = await call(handler, post({ word: "docked", rhymeKey: "AA K T" }));

    expect(answered.status).toBe(409);
    expect(JSON.parse(answered.body).error).toContain("already declined against AA K T");
    expect(onDisk()).toEqual([{ word: "docked", rhymeKey: "AA K T" }]);
  });

  it("relays a file it could not write to, rather than reporting success", async () => {
    // A path whose parent is a *file* cannot be written, and the cause names it.
    writeFileSync(path, "");
    const handler = editorMiddleware(
      editorDeclineSpec({ declinesPath: join(path, "declines.txt"), unconfirmedPath }),
    );
    const answered = await call(handler, post({ word: "docked", rhymeKey: "AA K T" }));

    expect(answered.status).toBe(500);
    expect(JSON.parse(answered.body).error).toContain("Could not record that Decline");
  });
});

describe("what counts as a Decline", () => {
  it("takes a word and a Rhyme Key, both required", () => {
    expect(declineWriteRequest(JSON.stringify({ word: "docked", rhymeKey: "AA K T" }))).toEqual({
      ok: true,
      word: "docked",
      rhymeKey: "AA K T",
    });
  });

  it("keeps the spaces inside a Rhyme Key and trims the ones around it", () => {
    expect(declineWriteRequest(JSON.stringify({ word: "docked", rhymeKey: " AA K T " }))).toEqual({
      ok: true,
      word: "docked",
      rhymeKey: "AA K T",
    });
  });

  it("refuses a Decline with no Rhyme Key, because the key is half the ruling", () => {
    const asked = declineWriteRequest(JSON.stringify({ word: "docked" }));

    expect(asked.ok).toBe(false);
    expect(asked.ok === false && asked.error).toContain("Appealed against another");
  });
});
