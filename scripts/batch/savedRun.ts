/**
 * A Batch run's progress, kept in a file beside the cached model calls until its
 * report is written, so a run stopped anywhere goes on from where it was. A
 * finished look is never replayed: the index holds the words it found by then,
 * and would hand them back as Answers. Not committed.
 */

import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import type { BatchSeed, TrustGate } from "../../src/batch.ts";
import { normaliseWord } from "../../src/cmudict.ts";
import type { RulingItem } from "../../src/rulingList.ts";
import type { HuntDay, HuntLeg, SavedRuling } from "./batchHunt.ts";
import { describeModel, runReportPath, type PinnedModel } from "../judge/modelCall.ts";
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
  /** Drawn at the start and kept by a resume. A run started fresh can share all else here with the one given up. */
  id: string;
  /** The day the run started. It dates all the run writes, on whatever day it is resumed. */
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
  /** Labels a model call as this run's, so a resume reads it back from the cache and no other run does. */
  label: (call: string) => string;
  /** Where its report goes, and no other run's: a report there says this run is finished. */
  readonly reportPath: string;
  save: () => void;
  finish: () => void;
}

export function savedRunAt(folder: string, asked: BatchAsked) {
  const path = resolve(folder, `batch-progress.${nameOf(asked)}.json`);
  const runWith = (progress: BatchProgress, resumed: boolean): BatchRun => ({
    path,
    resumed,
    progress,
    label: (call) => `${call}.${progress.id}`,
    reportPath: runReportPath(progress.date, reportStem(asked, progress.block, progress.settings.player), progress.run, progress.id),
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
      runWith({ id: randomUUID().slice(0, 8), ...fresh, looks: newLooks(fresh.block) }, false),
  };
}

/** What names a Batch's run reports and numbers its runs. */
export function reportStem(asked: BatchAsked, block: readonly BatchSeed[], player: PinnedModel): string {
  const what = "from" in asked ? `${asked.from}..${asked.to}` : `seeds.${block.map((s) => s.seedWord).join("-").slice(0, 60)}`;
  return `batch.${what}.${player.id}`;
}

/** How to give up a saved run, and what that costs. */
export const startFresh = (path: string): string =>
  `To start fresh, delete ${path}. Its model calls are then made again, and what this run landed stays in data/, ` +
  "where the new looks do not count it and you are never asked about it.";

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
