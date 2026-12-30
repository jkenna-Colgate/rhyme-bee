import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { IndexStaleness } from "../../../scripts/shared/indexArtifact.ts";
import { openDataFiles } from "../../../scripts/shared/dataFiles.ts";
import { indexStatus, porcelainCodes, writtenStatus } from "../editorStatusReport.ts";
import {
  WRITTEN_FILES,
  WRITTEN_GROUPS,
  pendingWork,
  type EditorStatus,
} from "../../src/editor/status.ts";

const ROOT = resolve("/repo");

describe("the files the pass is accountable for", () => {
  it("is six groups over seven paths", () => {
    expect(WRITTEN_GROUPS).toHaveLength(6);
    expect(WRITTEN_FILES).toEqual([
      "data/tier-overrides.csv",
      "data/demotions.txt",
      "data/declines.txt",
      "data/supplement.csv",
      "data/deferred-readings.jsonl",
      "data/unconfirmed-rhymes.txt",
      "data/schedule.json",
    ]);
  });

  it("spells each path as the module that writes it does", () => {
    const data = openDataFiles(resolve(ROOT, "data"));
    const written = [
      data.tierOverrides,
      data.demotions,
      data.declines,
      data.supplement,
      data.deferredReadings,
      data.unconfirmedRhymes,
      data.schedule,
    ];
    expect(WRITTEN_FILES.map((path) => resolve(ROOT, path))).toEqual(written.map((file) => file.path));
  });

  it("names the standing Declines, which nothing can regenerate", () => {
    expect(WRITTEN_FILES).toContain("data/declines.txt");
  });

  it.each([
    ["the Unconfirmed Rhymes, which a Decline shortens", "data/unconfirmed-rhymes.txt"],
    ["the Schedule, which Submit's rebuild can repair", "data/schedule.json"],
  ])("shows a change to %s as not committed", (_, path) => {
    const statuses = writtenStatus(porcelainCodes(` M ${path}\n`), new Set(WRITTEN_FILES));

    expect(statuses.filter((file) => file.state !== "clean")).toEqual([
      { path, state: "uncommitted" },
    ]);
  });

  it("names every path exactly once, so no file gets two states on one screen", () => {
    expect(new Set(WRITTEN_FILES).size).toBe(WRITTEN_FILES.length);
  });
});

describe("naming the input that made the index stale", () => {
  const staleness = (input: string): IndexStaleness => ({
    stale: true,
    reason: "input-newer",
    input,
  });

  it("strips the repo root, so no home directory reaches the browser", () => {
    const status = indexStatus(staleness(resolve(ROOT, "data/tier-overrides.csv")), ROOT);

    expect(status.input).toBe("data/tier-overrides.csv");
  });

  it("normalises Windows separators, so the path reads the same on both platforms", () => {
    const status = indexStatus(staleness(resolve(ROOT, "src/normalise.ts")), ROOT);

    expect(status.input).toBe("src/normalise.ts");
    expect(status.input).not.toContain("\\");
  });

  it("drops a path outside the root rather than relaying a run of ../", () => {
    expect(indexStatus(staleness(resolve(ROOT, "../elsewhere/data.csv")), ROOT).input).toBeNull();
  });

  it("carries no input when no input settled it", () => {
    expect(indexStatus({ stale: true, reason: "no-artifact" }, ROOT)).toEqual({
      stale: true,
      reason: "no-artifact",
      input: null,
    });
    expect(indexStatus({ stale: false, reason: null }, ROOT)).toEqual({
      stale: false,
      reason: null,
      input: null,
    });
  });
});

describe("reading what git said", () => {
  it("takes the two-letter code and the path from each line", () => {
    const codes = porcelainCodes(" M data/demotions.txt\n?? data/tier-overrides.csv\n");

    expect(codes.get("data/demotions.txt")).toBe(" M");
    expect(codes.get("data/tier-overrides.csv")).toBe("??");
  });

  it("takes the new path of a rename, which is the path the tool writes", () => {
    const codes = porcelainCodes("R  data/old.txt -> data/demotions.txt\n");

    expect(codes.get("data/demotions.txt")).toBe("R ");
  });

  it("drops lines naming a file the tool does not write", () => {
    expect(porcelainCodes(" M src/session.ts\n\n").size).toBe(0);
  });

  it("reads CRLF output, which is what git prints through a Windows pipe", () => {
    expect(porcelainCodes(" M data/demotions.txt\r\n").get("data/demotions.txt")).toBe(" M");
  });
});

describe("what each written file's state is", () => {
  const present = new Set(["data/demotions.txt", "data/supplement.csv"]);
  const stateOf = (statuses: ReturnType<typeof writtenStatus>, path: string) =>
    statuses.find((file) => file.path === path)?.state;

  it("answers a file git named as uncommitted, whatever the code", () => {
    const codes = new Map([
      ["data/demotions.txt", " M"],
      ["data/supplement.csv", "A "],
    ]);
    const statuses = writtenStatus(codes, present);

    expect(stateOf(statuses, "data/demotions.txt")).toBe("uncommitted");
    expect(stateOf(statuses, "data/supplement.csv")).toBe("uncommitted");
  });

  it("answers clean for a file that exists and that git said nothing about", () => {
    expect(stateOf(writtenStatus(new Map(), present), "data/demotions.txt")).toBe("clean");
  });

  it("answers absent for a file no pass has written yet", () => {
    expect(stateOf(writtenStatus(new Map(), present), "data/tier-overrides.csv")).toBe("absent");
  });

  it("answers ignored for a file git has been told not to see", () => {
    const codes = new Map([["data/tier-overrides.csv", "!!"]]);

    expect(stateOf(writtenStatus(codes, new Set()), "data/tier-overrides.csv")).toBe("ignored");
  });

  it("answers unknown for every file when git could not be asked", () => {
    const statuses = writtenStatus(null, present);

    expect(statuses.map((file) => file.state)).toEqual(WRITTEN_FILES.map(() => "unknown"));
  });

  it("answers for every written path, in the order the screen groups them", () => {
    expect(writtenStatus(new Map(), present).map((file) => file.path)).toEqual([...WRITTEN_FILES]);
  });
});

describe("what enables Submit", () => {
  const status = (stale: boolean): EditorStatus => ({
    index: { stale, reason: stale ? "input-newer" : null, input: null },
    written: [],
  });

  it("is enabled by a queued add, as it was before", () => {
    expect(pendingWork(1, status(false))).toBe(true);
  });

  it("is enabled by a stale index with nothing queued", () => {
    expect(pendingWork(0, status(true))).toBe(true);
  });

  it("is disabled when nothing is queued and the index holds everything", () => {
    expect(pendingWork(0, status(false))).toBe(false);
  });

  it("treats a status that has not arrived as nothing pending", () => {
    expect(pendingWork(0, null)).toBe(false);
    expect(pendingWork(2, null)).toBe(true);
  });

  it("is not enabled by a staleness reason its own rebuild cannot answer", () => {
    const stale = (reason: "no-artifact" | "missing-input"): EditorStatus => ({
      index: { stale: true, reason, input: reason === "missing-input" ? "data/words.txt" : null },
      written: [],
    });

    expect(pendingWork(0, stale("no-artifact"))).toBe(false);
    expect(pendingWork(0, stale("missing-input"))).toBe(false);
  });

  it("is enabled by a queued add over an unanswerable staleness reason too", () => {
    const status: EditorStatus = { index: { stale: true, reason: "no-artifact", input: null }, written: [] };

    expect(pendingWork(1, status)).toBe(true);
  });
});
