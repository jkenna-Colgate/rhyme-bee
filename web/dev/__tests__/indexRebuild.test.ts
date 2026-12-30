import { EventEmitter } from "node:events";
import type { ChildProcess, ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { RhymeIndex } from "../../../src/rhymeIndex.ts";
import type { IndexCache } from "../builtIndex.ts";
import { makeRebuild } from "../indexRebuild.ts";

class FakeChild extends EventEmitter {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly pid = 4242;
  ownKillCalls = 0;

  kill(): boolean {
    this.ownKillCalls += 1;
    return true;
  }
}

const NEVER = 60_000;

// The build is faked: `scripts/index/build-index.ts` ignores cwd, so from a temp root a
// real one would fail or rebuild the repository's own index.
function harness(timeoutMs = NEVER) {
  const child = new FakeChild();
  const spawnArgs: unknown[][] = [];
  const killed: ChildProcess[] = [];
  let forgets = 0;

  const cache: IndexCache = {
    index: (): RhymeIndex => {
      throw new Error("a rebuild does not read the index");
    },
    knownnessThreshold: (): number => {
      throw new Error("a rebuild does not read the threshold");
    },
    forget: () => {
      forgets += 1;
    },
  };

  const rebuild = makeRebuild({
    cache,
    spawn: ((...args: unknown[]) => {
      spawnArgs.push(args);
      return child as unknown as ChildProcessWithoutNullStreams;
    }) as unknown as typeof spawn,
    kill: (target) => killed.push(target),
    timeoutMs,
  });

  return { child, rebuild, spawnArgs, killed, forgets: () => forgets };
}

// ADR-0016: every figure the Editor's Pass shows comes off the real artifact, so a
// rebuild must drop the loaded index.
describe("makeRebuild", () => {
  it("forgets the loaded index when the build exits 0", async () => {
    const { child, rebuild, spawnArgs, forgets } = harness();
    const running = rebuild("/tmp/some-root");
    child.emit("close", 0);

    expect(await running).toEqual({ ok: true });
    expect(forgets()).toBe(1);
    expect(spawnArgs[0]?.[2]).toMatchObject({ cwd: "/tmp/some-root" });
  });

  it("forgets the loaded index when the build exits non-zero", async () => {
    const { child, rebuild, forgets } = harness();
    const running = rebuild("/tmp/some-root");
    child.stderr.emit("data", "cmudict.dict:41: unparseable");
    child.emit("close", 2);

    expect(await running).toEqual({
      ok: false,
      error: "npm run build:index exited 2.\ncmudict.dict:41: unparseable",
    });
    expect(forgets()).toBe(1);
  });

  it("forgets the loaded index when the spawn itself errors", async () => {
    const { child, rebuild, forgets } = harness();
    const running = rebuild("/tmp/some-root");
    child.emit("error", new Error("spawn npm ENOENT"));

    expect(await running).toEqual({ ok: false, error: "spawn npm ENOENT" });
    expect(forgets()).toBe(1);
  });

  it("forgets the loaded index when the build is abandoned on the timeout", async () => {
    const { rebuild, forgets } = harness(1);
    const result = await rebuild("/tmp/some-root");

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("did not finish within");
    expect(forgets()).toBe(1);
  });

  it("abandons the build with the injected kill, not the child's own", async () => {
    const { child, rebuild, killed } = harness(1);
    await rebuild("/tmp/some-root");

    expect(killed).toEqual([child]);
    expect(child.ownKillCalls).toBe(0);
  });

  it("settles once and forgets once when a close arrives after the timeout", async () => {
    const { child, rebuild, forgets } = harness(1);
    const running = rebuild("/tmp/some-root");
    const timedOut = await running;

    child.emit("close", 0);

    expect(timedOut.ok).toBe(false);
    expect(forgets()).toBe(1);
  });

  it("names the exit code and carries the last twenty lines of the output", async () => {
    const { child, rebuild } = harness();
    const running = rebuild("/tmp/some-root");
    child.stdout.emit("data", numbered(1, 25));
    child.stderr.emit("data", `\n${numbered(26, 30)}`);
    child.emit("close", 1);

    const result = await running;
    expect(result.ok).toBe(false);
    const lines = (result.ok === false ? result.error : "").split("\n");
    expect(lines[0]).toBe("npm run build:index exited 1.");
    expect(lines.slice(1)).toEqual(numbered(11, 30).split("\n"));
  });
});

function numbered(first: number, last: number): string {
  const lines: string[] = [];
  for (let n = first; n <= last; n += 1) lines.push(`line-${n}`);
  return lines.join("\n");
}
