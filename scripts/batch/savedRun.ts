/**
 * A Batch run's progress, kept in a file beside the cached model calls until its
 * report is written, so a run stopped anywhere goes on from where it was. A
 * finished look is never replayed: the index holds the words it found by then,
 * and would hand them back as Answers. Not committed.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import type { BatchSeed, TrustGate } from "../../src/batch.ts";
import { normaliseWord } from "../../src/cmudict.ts";
import type { RulingItem } from "../../src/rulingList.ts";
import type { HuntDay, HuntLeg, SavedRuling } from "../batchHunt.ts";
import { describeModel, type PinnedModel } from "../modelCall.ts";
import { replaceFile } from "../shared/replaceFile.ts";
import { newLooks, type Looks } from "./looks.ts";

/** What the command line named: the dates, or the Seed Words as typed. */
export type BatchAsked = { from: string; to: string } | { seeds: readonly string[] };

/** The settings a run keeps to its end: its looks were counted under them. */
export interface BatchSettings {
  gate: TrustGate;
  offKeyRatio: number;
  player: PinnedModel;
  judge: PinnedModel;
}

export interface BatchProgress {
  /** The day the run started. It dates all the run writes, on whatever day it is resumed, so its report has one name. */
  date: string;
  run: number;
  settings: BatchSettings;
  /** As it was when the run started: a day may since have been played, or a failed Seed Word replaced by the build. */
  block: BatchSeed[];
  looks: Looks;
  /** From the last model call on. */
  sitting?: BatchSitting;
}

export interface BatchSitting {
  /** Null when the looks stopped at the call cap. */
  hunt: { days: HuntDay[]; leg: HuntLeg } | null;
  items: RulingItem[];
  /** In the order of the words put, so the next word put is the one after the last here. */
  rulings: SavedRuling[];
}

export interface BatchRun {
  readonly path: string;
  readonly resumed: boolean;
  /** Changed in place, and kept by `save`. */
  readonly progress: BatchProgress;
  save: () => void;
  finish: () => void;
}

export function savedRunAt(folder: string, asked: BatchAsked) {
  const path = resolve(folder, `batch-progress.${nameOf(asked)}.json`);
  const runWith = (progress: BatchProgress, resumed: boolean): BatchRun => ({
    path,
    resumed,
    progress,
    save() {
      mkdirSync(folder, { recursive: true });
      replaceFile(path, JSON.stringify(progress));
    },
    finish: () => rmSync(path, { force: true }),
  });
  return {
    path,
    /** The run this Batch stopped in, or null. Throws when it does not read, or was started with other settings. */
    resume(settings: BatchSettings): BatchRun | null {
      if (!existsSync(path)) return null;
      const progress = readProgress(path);
      const changed = changedSettings(progress.settings, settings);
      if (changed.length > 0) {
        throw new Error(
          `run ${progress.run}, started ${progress.date}, stopped part way with ${changed.join(", and ")}. ` +
          `Give it its own settings to resume it. ${startFresh(path)}`,
        );
      }
      return runWith(progress, true);
    },
    start: (fresh: Pick<BatchProgress, "date" | "run" | "settings" | "block">): BatchRun =>
      runWith({ ...fresh, looks: newLooks(fresh.block) }, false),
  };
}

/** How to give up a saved run, and what that costs. */
export const startFresh = (path: string): string =>
  `To start fresh, delete ${path}: what the run landed stays in data/, but the words it wrote in are then never put to you.`;

function readProgress(path: string): BatchProgress {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as BatchProgress;
  } catch (e) {
    throw new Error(`the saved run does not read (${(e as Error).message}). ${startFresh(path)}`);
  }
}

function changedSettings(was: BatchSettings, now: BatchSettings): string[] {
  const told = (s: BatchSettings) => [
    ["--k ", String(s.gate.k)],
    ["--n ", String(s.gate.n)],
    ["--off-key-ratio ", String(s.offKeyRatio)],
    ["the Synthetic Player ", describeModel(s.player)],
    ["the Judge ", describeModel(s.judge)],
  ] as const;
  const asked = told(now);
  return told(was).flatMap(([name, value], i) => (value === asked[i]![1] ? [] : [`${name}${value}, not ${asked[i]![1]}`]));
}

function nameOf(asked: BatchAsked): string {
  if ("from" in asked) return `${asked.from}..${asked.to}`;
  const seeds = asked.seeds.map((entry) => {
    const [word, ...key] = entry.split("=");
    return [normaliseWord(word!), ...key.map((k) => k.trim())].join("=");
  });
  return `seeds.${createHash("sha1").update([...new Set(seeds)].sort().join("\n")).digest("hex").slice(0, 16)}`;
}
