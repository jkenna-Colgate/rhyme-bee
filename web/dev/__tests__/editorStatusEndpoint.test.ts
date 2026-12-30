import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { IndexStaleness } from "../../../scripts/shared/indexArtifact.ts";
import { repoRoot } from "../../../scripts/shared/repoRoot.ts";
import { editorStatusSpec } from "../editorStatusPlugin.ts";
import { editorMiddleware } from "../editorRoute.ts";
import { callRoute as call } from "./routeCall.ts";
import { porcelainCodes, writtenStatus } from "../editorStatusReport.ts";
import { WRITTEN_FILES, type EditorStatus } from "../../src/editor/status.ts";
import { uncommittedPorcelain } from "../workingTree.ts";

function endpoint(
  options: {
    staleness?: () => IndexStaleness;
    porcelain?: () => Promise<string | null>;
    present?: () => ReadonlySet<string>;
  } = {},
) {
  const asks: string[] = [];
  const handler = editorMiddleware(
    editorStatusSpec({
      staleness:
        options.staleness ??
        (() => {
          asks.push("staleness");
          return { stale: false, reason: null };
        }),
      porcelain:
        options.porcelain ??
        (() => {
          asks.push("porcelain");
          return Promise.resolve("");
        }),
      present:
        options.present ??
        (() => {
          asks.push("present");
          return new Set(WRITTEN_FILES);
        }),
    }),
  );
  return { handler, asks };
}

describe("reading the status", () => {
  it("answers both halves: the index, and every written file", async () => {
    const answered = await call(endpoint().handler);
    const status = JSON.parse(answered.body) as EditorStatus;

    expect(answered.status).toBe(200);
    expect(status.index).toEqual({ stale: false, reason: null, input: null });
    expect(status.written.map((file) => file.path)).toEqual([...WRITTEN_FILES]);
    expect(status.written.every((file) => file.state === "clean")).toBe(true);
  });

  it("reports a stale index, naming the input relative to the repo", async () => {
    const { handler } = endpoint({
      staleness: () => ({
        stale: true,
        reason: "input-newer",
        input: resolve(repoRoot, "data/tier-overrides.csv"),
      }),
    });
    const status = JSON.parse((await call(handler)).body) as EditorStatus;

    expect(status.index).toEqual({
      stale: true,
      reason: "input-newer",
      input: "data/tier-overrides.csv",
    });
  });

  it("keeps a repository with no artifact distinct from a stale one", async () => {
    const { handler } = endpoint({ staleness: () => ({ stale: true, reason: "no-artifact" }) });
    const status = JSON.parse((await call(handler)).body) as EditorStatus;

    expect(status.index).toEqual({ stale: true, reason: "no-artifact", input: null });
  });

  it("reports every file as unknown when git could not be asked", async () => {
    const { handler } = endpoint({ porcelain: () => Promise.resolve(null) });
    const status = JSON.parse((await call(handler)).body) as EditorStatus;

    expect(status.written.map((file) => file.state)).toEqual(WRITTEN_FILES.map(() => "unknown"));
  });
});

describe("what the endpoint will not do or say", () => {
  it("answers anything but GET with this route's own refusal, and asks nothing", async () => {
    const { handler, asks } = endpoint();
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const answered = await call(handler, { method });

      expect(answered.status).toBe(405);
      expect(answered.headers["Allow"]).toBe("GET");
      expect(JSON.parse(answered.body)).toEqual({
        error: "Read the status with GET. It changes nothing.",
      });
      expect(answered.nexted).toBe(false);
    }
    expect(asks).toEqual([]);
  });

  it("asks git and the artifact nothing when the body was refused", async () => {
    const { handler, asks } = endpoint();
    const answered = await call(handler, { headers: { "content-length": "99999" } });

    expect(answered.status).toBe(413);
    expect(asks).toEqual([]);
  });

  it("keeps the machine out of the reply when the staleness read throws, and logs the cause whole", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const cause = new Error(
      `ENOENT: no such file or directory, open '${repoRoot}/dist-data/x.json'`,
    );
    const { handler } = endpoint({
      staleness: () => {
        throw cause;
      },
    });
    const answered = await call(handler);
    const { error } = JSON.parse(answered.body) as { error: string };

    expect(answered.status).toBe(500);
    expect(error).toMatch(/status could not be read/i);
    expect(error).not.toContain(repoRoot);
    expect(error).not.toMatch(/ENOENT/);
    expect(logged).toHaveBeenCalledWith(expect.any(String), cause);
    logged.mockRestore();
  });

  it("carries no absolute path anywhere in a successful response", async () => {
    const { handler } = endpoint({
      staleness: () => ({
        stale: true,
        reason: "missing-input",
        input: resolve(repoRoot, "data/words.txt"),
      }),
      porcelain: () => Promise.resolve(" M data/demotions.txt\n!! data/tier-overrides.csv\n"),
    });
    const answered = await call(handler);

    expect(answered.status).toBe(200);
    expect(answered.body).not.toContain(repoRoot);
    expect(answered.body).not.toContain(tmpdir());
    expect(answered.body).not.toMatch(/[A-Za-z]:[\\/]/);
    expect(answered.body).not.toMatch(/"[\\/]/);
  });
});

describe("what git actually says, over a repository built to say it", () => {
  function scratchRepo(): string {
    const root = mkdtempSync(resolve(tmpdir(), "rhyme-bee-status-"));
    const git = (...args: string[]) =>
      execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });

    git("init", "--quiet");
    git("config", "user.email", "editor@example.invalid");
    git("config", "user.name", "The Editor");

    mkdirSync(resolve(root, "data"));
    writeFileSync(resolve(root, ".gitignore"), "*.csv\n!/data/supplement.csv\n");
    writeFileSync(resolve(root, "data/demotions.txt"), "kate proper-noun\n");
    writeFileSync(resolve(root, "data/supplement.csv"), "bust,B AH1 S T,2026-12-29,maintainer,\n");
    git("add", ".");
    // A signing prompt in a throwaway repository would hang the suite on any machine
    // configured to sign.
    git("-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "the pass so far");
    return root;
  }

  async function statesIn(root: string): Promise<Record<string, string>> {
    const output = await uncommittedPorcelain(root, WRITTEN_FILES);
    const present = new Set(WRITTEN_FILES.filter((path) => existsSync(resolve(root, path))));
    const statuses = writtenStatus(output === null ? null : porcelainCodes(output), present);
    return Object.fromEntries(statuses.map((file) => [file.path, file.state]));
  }

  it("tells a committed file from one with rows written since", async () => {
    const root = scratchRepo();

    expect(await statesIn(root)).toMatchObject({
      "data/demotions.txt": "clean",
      "data/supplement.csv": "clean",
      "data/deferred-readings.jsonl": "absent",
    });

    writeFileSync(resolve(root, "data/demotions.txt"), "kate proper-noun\nnigel proper-noun\n");
    writeFileSync(resolve(root, "data/deferred-readings.jsonl"), '{"word":"earache"}\n');

    expect(await statesIn(root)).toMatchObject({
      "data/demotions.txt": "uncommitted",
      "data/deferred-readings.jsonl": "uncommitted",
      "data/supplement.csv": "clean",
    });
  });

  it("reports a file its ignore rules hide, rather than calling it committed", async () => {
    const root = scratchRepo();
    writeFileSync(resolve(root, "data/tier-overrides.csv"), "counterthrust,bonus\n");

    expect((await statesIn(root))["data/tier-overrides.csv"]).toBe("ignored");
  });

  it("reports the same file as uncommitted once the ignore rule exempts it", async () => {
    const root = scratchRepo();
    writeFileSync(resolve(root, ".gitignore"), "*.csv\n!/data/supplement.csv\n!/data/tier-overrides.csv\n");
    writeFileSync(resolve(root, "data/tier-overrides.csv"), "counterthrust,bonus\n");

    expect((await statesIn(root))["data/tier-overrides.csv"]).toBe("uncommitted");
  });

  it("answers null where there is no repository, rather than a message about the machine", async () => {
    const outside = mkdtempSync(resolve(tmpdir(), "rhyme-bee-nogit-"));

    expect(await uncommittedPorcelain(outside, WRITTEN_FILES)).toBeNull();
  });
});
