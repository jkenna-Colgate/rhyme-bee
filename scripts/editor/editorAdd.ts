import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normaliseWord, parseCmudict } from "../../src/cmudict.ts";
import type { Pronunciation } from "../../src/phonology.ts";
import { parseWordList } from "../../src/pipeline.ts";
import { localCalendarDate, scheduledDayFor, type Schedule } from "../../src/schedule.ts";
import { applySupplement, type SupplementRow } from "../../src/supplement.ts";
import {
  evidenceContextFrom,
  gatherEvidence,
  verifyReading,
  type EvidenceContext,
  type WordEvidence,
} from "../../src/supplementEvidence.ts";
import { killTree } from "../shared/killTree.ts";
import type {
  AddOutcome,
  AddTarget,
  DeferredOutcome,
  ScheduledAddTarget,
  WordOutcome,
  WrittenOutcome,
} from "./addOutcome.ts";
import type { DeferredRecord } from "./editorDeferred.ts";
import { parseReading } from "./editorReading.ts";
import type { DataFiles } from "../shared/dataFiles.ts";

export type AgentAuthor = (evidence: WordEvidence) => Promise<Pronunciation | null>;

export async function resolveAddOutcome(
  words: readonly string[],
  aim: AddTarget,
  ctx: EvidenceContext,
  authorReading: AgentAuthor = authorWithAgent,
): Promise<AddOutcome> {
  const { target, provenance, seed } = aim;
  const results: WordOutcome[] = [];

  for (const supplied of words) {
    const evidence = gatherEvidence(supplied, target, ctx);
    const word = evidence.word;

    // Refused, not deferred: deferring says "later", and a name is never.
    if (evidence.isName) {
      results.push({ outcome: "refused-name", word });
      continue;
    }

    if (evidence.direct.length > 0) {
      results.push(
        evidence.rhymesDirectly
          ? { outcome: "already-reads", word, readings: evidence.direct }
          : { outcome: "reads-on-another-key", word, readings: evidence.direct },
      );
      continue;
    }

    // Held to `verifyReading` already, as an authored reading is below (ADR-0014).
    if (evidence.composed !== null) {
      results.push({ outcome: "written", word, phonemes: evidence.composed.phonemes, composed: evidence.composed });
      continue;
    }

    const authored = await authorReading(evidence);
    if (authored === null) {
      results.push({ outcome: "deferred", word, reason: "agent-unavailable", proposed: null });
    } else if (verifyReading(authored, target)) {
      results.push({ outcome: "written", word, phonemes: authored, composed: null });
    } else {
      results.push({ outcome: "deferred", word, reason: "agent-reading-failed-verification", proposed: authored });
    }
  }

  return { target, provenance, seed, words: results };
}

export interface AddDeps {
  data: DataFiles;
  author?: AgentAuthor;
  appealed?: readonly string[];
  /** Read afresh by default, because a previous add may have written the supplement. */
  context?: EvidenceContext;
  today?: () => string;
}

export async function add(
  words: readonly string[],
  aim: AddTarget,
  deps: AddDeps,
): Promise<AddOutcome> {
  const outcome = await resolveAddOutcome(words, aim, deps.context ?? pinnedEvidenceContext(deps.data), deps.author);
  const date = (deps.today ?? localCalendarDate)();
  deps.data.supplement.append(addedRows(outcome, deps.appealed ?? [], date));
  deps.data.deferredReadings.append(deferredRecords(outcome, new Date().toISOString()));
  return outcome;
}

function addedRows(outcome: AddOutcome, appealed: readonly string[], date: string): SupplementRow[] {
  const asked = new Set(appealed.map(normaliseWord));
  return outcome.words
    .filter((w): w is WrittenOutcome => w.outcome === "written")
    .map(({ word, phonemes }) => ({
      word,
      readings: [phonemes],
      date,
      by: "maintainer",
      note: asked.has(word)
        ? `Editor's Pass add, a player Appealed it (${outcome.provenance})`
        : "Editor's Pass add (#134)",
    }));
}

function deferredRecords(outcome: AddOutcome, timestamp: string): DeferredRecord[] {
  return outcome.words
    .filter((w): w is DeferredOutcome => w.outcome === "deferred")
    .map((w) => ({
      word: w.word,
      rhymeKey: outcome.target,
      reason: w.reason,
      proposed: w.proposed,
      timestamp,
    }));
}

/**
 * The same stack the index build reads (`src/manufacture.ts`). Any other judges under a different phonology from
 * the one that set the target, and reports a disagreement about the accent as one about the rhyme.
 *
 * A snapshot: folding each accepted reading back in would make the order of the words in one add matter.
 */
export function pinnedEvidenceContext(data: DataFiles): EvidenceContext {
  const read = (name: string) => readFileSync(resolve(data.folder, name), "utf8");
  const pronunciations = parseCmudict(read("cmudict.dict"));
  const words = parseWordList(read("words.txt"));
  const names = parseWordList(read("names.txt"));
  applySupplement(data.supplement.text(), { pronunciations, words, names });
  return evidenceContextFrom({ pronunciations, words, names });
}

/** On the maintainer's subscription. Never throws: a missing CLI, a failure, bad output and a hang all defer the word. */
export function authorWithAgent(evidence: WordEvidence): Promise<Pronunciation | null> {
  const { word, target } = evidence;
  const prompt = [
    `Write the General American CMUdict/ARPAbet pronunciation of the English word "${word}".`,
    `It must rhyme on the Rhyme Key ${target} — that is, the phonemes from its last`,
    `stressed vowel to the end of the word must be exactly: ${target}.`,
    "",
    "Use ARPAbet phonemes with stress digits on vowels (0 unstressed, 1 primary,",
    "2 secondary), separated by single spaces. A compound's final element usually",
    "takes secondary rather than primary stress.",
    ...correctionContext(evidence),
    "",
    "Respond with ONLY the phonemes on one line. No word, no quotes, no explanation.",
  ].join("\n");

  return new Promise((done) => {
    const child = spawn("claude", ["-p", "--model", "sonnet"], { shell: true });
    let stdout = "";
    let settled = false;
    const settle = (reading: Pronunciation | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done(reading);
    };
    // `error` and `close` miss a CLI that hangs (a login prompt, a stalled
    // network), so the wait is bounded here.
    const timer = setTimeout(() => {
      killTree(child);
      settle(null);
    }, AGENT_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", () => {});
    child.on("error", () => settle(null));
    child.on("close", (code) => settle(code === 0 ? parseReading(stdout) : null));
    child.stdin.end(prompt);
  });
}

/**
 * A list, because the reading being corrected is not always the first, and naming one as "the current reading"
 * invites the agent to reproduce it.
 */
function correctionContext({ direct, target }: WordEvidence): string[] {
  if (direct.length === 0) return [];
  return [
    "",
    "The pinned sources already read this word, and the reading is wrong — it is",
    `not on ${target}. What they currently say, with the Rhyme Key each computes to:`,
    ...direct.map((r) => `  ${r.phonemes.join(" ")}  →  ${r.key ?? "no stressed vowel"}`),
    "Correct it. Usually the phonemes are right and the stress is on the wrong vowel.",
  ];
}

/** One word answers in seconds; erring long, because too short defers a word the agent would have authored. */
const AGENT_TIMEOUT_MS = 60_000;

export function targetIn(schedule: Schedule, date: string): ScheduledAddTarget | null {
  const day = scheduledDayFor(schedule, date);
  if (day === null) return null;
  return {
    target: day.rhymeKey,
    provenance: `${date}, the ${day.seed} Puzzle`,
    seed: day.seed,
  };
}
