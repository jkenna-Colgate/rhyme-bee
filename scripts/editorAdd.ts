/**
 * The add half of the Editor's Pass: compose a reading for a missing word from a
 * compound split, hand what it cannot resolve to an agent, hold both to
 * `verifyReading` (ADR-0014), append what passes to `data/supplement.dict` and
 * what fails to the deferred queue. Reads the pinned sources, never the built index.
 *
 * Writes `data/` and spawns `claude -p`. The writes stay in `add` rather than in
 * a caller, so no consumer of an `AddOutcome` can forget to perform them.
 */

import { spawn } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { normaliseWord, parseCmudict } from "../src/cmudict.ts";
import type { Pronunciation, RhymeKey } from "../src/phonology.ts";
import { parseWordList } from "../src/pipeline.ts";
import { scheduledDayFor, type Schedule } from "../src/schedule.ts";
import { applySupplement } from "../src/supplement.ts";
import {
  evidenceContextFrom,
  gatherEvidence,
  verifyReading,
  type EvidenceContext,
  type WordEvidence,
  type WordReading,
} from "../src/supplementEvidence.ts";
import { DEFERRED_READINGS_PATH } from "../web/deferredFile.ts";
import { killTree } from "../web/killTree.ts";
import type {
  AddOutcome,
  AddTarget,
  DeferredOutcome,
  ScheduledAddTarget,
  WordOutcome,
  WrittenOutcome,
} from "../web/src/editor/addOutcome.ts";
import type { DeferredReading } from "./editorDeferred.ts";
import { parseReading } from "./editorReading.ts";
import { fail, root } from "./editorShell.ts";

/** How an add asks an agent to author a reading: real in `add`, stubbed in tests. */
export type AgentAuthor = (evidence: WordEvidence) => Promise<Pronunciation | null>;

/**
 * Per word: a name is refused, a word that already reads is left alone as a
 * correction, else a compound split is tried and then an agent. Every word is
 * judged against the same `ctx`, so order carries no meaning and no word can be
 * a part of another's split within one call.
 */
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

/** What `add` takes from a caller instead of reaching for itself; every default is the real thing. */
export interface AddDeps {
  /** How a word no split resolves gets a reading. `authorWithAgent`, live. */
  author?: AgentAuthor;
  /** Where accepted readings land. `data/supplement.dict`, live. */
  supplementPath?: string;
  /** Where misses land. `data/deferred-readings.jsonl`, live. */
  deferredPath?: string;
  /**
   * Words raised from the Candidate Queue rather than typed. Each gets a comment
   * above its supplement line saying a player asked for it. Changes no judgement.
   */
  appealed?: readonly string[];
  /** Defaults to `pinnedEvidenceContext()`, read afresh because a previous add may have written the supplement. */
  context?: EvidenceContext;
}

/** Judges the words, writes what reached a reading and what was deferred, and returns the outcome. */
export async function add(
  words: readonly string[],
  aim: AddTarget,
  deps: AddDeps = {},
): Promise<AddOutcome> {
  const outcome = await resolveAddOutcome(words, aim, deps.context ?? pinnedEvidenceContext(), deps.author);
  appendToSupplement(
    writtenReadings(outcome, deps.appealed ?? []),
    deps.supplementPath ?? resolve(root, "data", SUPPLEMENT),
  );
  appendToDeferredQueue(deferredReadings(outcome), deps.deferredPath ?? DEFERRED_READINGS_PATH);
  return outcome;
}

/** One accepted reading, and the comment above it (`null` for an editor's own add). */
interface SupplementEntry {
  reading: WordReading;
  note: string | null;
}

/** Matched by normalised spelling, which is what `gatherEvidence` reports back on the outcome. */
function writtenReadings(outcome: AddOutcome, appealed: readonly string[]): SupplementEntry[] {
  const asked = new Set(appealed.map(normaliseWord));
  return outcome.words
    .filter((w): w is WrittenOutcome => w.outcome === "written")
    .map((w) => ({
      reading: { word: w.word, phonemes: w.phonemes },
      note: asked.has(w.word) ? provenanceNote(w.word, outcome.provenance) : null,
    }));
}

/**
 * A whole line rather than a trailing gloss: the supplement's parser strips only
 * lines that start with `#`, and would read a trailing comment as phonemes.
 */
function provenanceNote(word: string, provenance: string): string {
  return `# ${word}: a player Appealed this word — raised from the Candidate Queue (${provenance}).`;
}

function deferredReadings(outcome: AddOutcome): DeferredReading[] {
  return outcome.words
    .filter((w): w is DeferredOutcome => w.outcome === "deferred")
    .map((w) => ({
      word: w.word,
      rhymeKey: outcome.target,
      reason: w.reason,
      proposed: w.proposed,
    }));
}

/**
 * The pinned inputs with the supplement merged over them and Normalisation on
 * top, the same stack the index build reads (`src/manufacture.ts`). Any other
 * stack judges under a different phonology from the one that set the target, and
 * reports a disagreement about the accent as one about the rhyme.
 *
 * A snapshot: a word accepted earlier in this invocation cannot be a part of a
 * later word's compound; that needs a second `editor:add`. Folding each accepted
 * reading back in would make the order of `--words` significant.
 */
export function pinnedEvidenceContext(): EvidenceContext {
  const read = (name: string) => readFileSync(resolve(root, "data", name), "utf8");
  const pronunciations = parseCmudict(read("cmudict.dict"));
  const words = parseWordList(read("words.txt"));
  const names = parseWordList(read("names.txt"));
  applySupplement(read(SUPPLEMENT), { pronunciations, words, names });
  return evidenceContextFrom({ pronunciations, words, names });
}

/**
 * Asks `claude -p` on the maintainer's subscription for a reading. Never throws
 * and never waits forever: a missing CLI, a failure, bad output and a hang all
 * defer the word.
 */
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
    // A word the sources already read is a correction, and the reading being
    // corrected is usually right except for which vowel is stressed (ADR-0009).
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
 * The readings the engine holds today, shown when the agent is correcting rather
 * than authoring. A list, because the reading being corrected is not always the
 * first, and naming one as "the current reading" invites the agent to reproduce it.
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

const SUPPLEMENT = "supplement.dict";
/** For the terminal's sentence only; the file's location lives in `web/deferredFile.ts`. */
const DEFERRED_QUEUE = "deferred-readings.jsonl";

/**
 * Written once. An editor's add carries no per-entry comment, because its reason
 * is constant (ADR-0014); a word a player asked for gets one, because that is not.
 */
const EDITOR_SECTION =
  "# --- Adds by the Editor's Pass: composed from a compound split and verified\n" +
  "# against the day's Rhyme Key before being written here (ADR-0014). ---";

function appendToSupplement(entries: SupplementEntry[], path: string): void {
  if (entries.length === 0) return;
  const existing = readFileSync(path, "utf8");
  const section = existing.includes(EDITOR_SECTION) ? "" : `\n${EDITOR_SECTION}\n`;
  const lines = entries
    .map(({ reading, note }) => {
      const entry = `${reading.word} ${reading.phonemes.join(" ")}`;
      return note === null ? entry : `${note}\n${entry}`;
    })
    .join("\n");
  appendFileSync(path, `${section}${lines}\n`);
}

/**
 * Append-only: nothing reads this file and then shortens it. It is what makes
 * the composition's miss rate countable, and the Candidate Queue reads it back.
 */
function appendToDeferredQueue(deferred: DeferredReading[], path: string): void {
  if (deferred.length === 0) return;
  const timestamp = new Date().toISOString();
  const lines = deferred.map((d) => JSON.stringify({ ...d, timestamp })).join("\n");
  appendFileSync(path, `${lines}\n`);
}

/** The terminal's rendering of an `AddOutcome`. Writes nothing. */
export function printAddOutcome(outcome: AddOutcome): void {
  const { target, provenance, words } = outcome;

  console.log("");
  console.log(`  Adding ${words.length} word(s) against ${target}  ·  ${provenance}`);
  console.log("");

  for (const w of words) {
    console.log(`  ${w.word}`);
    printWordOutcome(w, target);
  }

  const written = words.filter((w) => w.outcome === "written");
  const deferred = words.filter((w) => w.outcome === "deferred");

  console.log("");
  if (written.length > 0) {
    console.log(`  ${written.length} reading(s) appended to data/${SUPPLEMENT}.`);
    console.log(`  Commit it, then npm run deploy — the fix applies to every Puzzle`);
    console.log(`  the word appears in, and a Session already in progress picks it up.`);
  }
  if (deferred.length > 0) {
    console.log(`  ${deferred.length} word(s) appended to data/${DEFERRED_QUEUE} for a later pass.`);
  }
  if (written.length === 0 && deferred.length === 0) {
    console.log(`  Nothing to write.`);
  }
  console.log("");
}

function printWordOutcome(w: WordOutcome, target: RhymeKey): void {
  switch (w.outcome) {
    case "refused-name":
      console.log(`    refused: a Proper Noun stays a Proper Noun, however well it rhymes.`);
      return;
    case "already-reads":
      console.log(
        `    already reads on ${target} — the reading an add would write is there, nothing to add.` +
          ` Whether it is an Answer or a Bonus Word is its wordhood and its Tier, not this.`,
      );
      for (const reading of w.readings) console.log(`      ${reading.phonemes.join(" ")}`);
      return;
    case "reads-on-another-key":
      console.log(
        `    already has a reading that does not rhyme. That is a CORRECTION, not an add:` +
          ` overriding an upstream pronunciation stays a deliberate hand-edit in` +
          ` data/supplement.dict.`,
      );
      for (const reading of w.readings) console.log(`      ${reading.phonemes.join(" ")}`);
      return;
    case "written":
      if (w.composed !== null) {
        const { head, tail, phonemes } = w.composed;
        console.log(`    composed  ${phonemes.join(" ")}`);
        console.log(
          `    from      ${head.word} (${head.phonemes.join(" ")}) + ` +
            `${tail.word} (${tail.phonemes.join(" ")}), the tail taking secondary stress`,
        );
      } else {
        console.log(`    no compound split reaches ${target} — asking the agent to author one.`);
        console.log(`    the agent proposed  ${w.phonemes.join(" ")}  — verified against ${target}.`);
      }
      return;
    case "deferred":
      console.log(`    no compound split reaches ${target} — asking the agent to author one.`);
      if (w.reason === "agent-unavailable") {
        console.log(`    the agent did not answer. Deferred.`);
      } else {
        console.log(
          `    the agent proposed  ${w.proposed!.join(" ")}, which does not reach ${target}. Deferred.`,
        );
      }
      return;
    default: {
      const exhaustive: never = w;
      throw new Error(`unreachable word outcome: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/**
 * The scheduled day's Rhyme Key, or `null` when the date is off the run. Callers
 * decide: the command exits, and the dev server must refuse one request rather
 * than take itself down with `process.exit`.
 */
export function targetIn(schedule: Schedule, date: string): ScheduledAddTarget | null {
  // A date past the first lap aims at the day it repeats.
  const day = scheduledDayFor(schedule, date);
  if (day === null) return null;
  return {
    target: day.rhymeKey,
    provenance: `${date}, the ${day.seed} Puzzle`,
    seed: day.seed,
  };
}

/** The Rhyme Key an add is aimed at, for a command: a date off the run is fatal. */
export function targetFor(schedule: Schedule, date: string): ScheduledAddTarget {
  const aim = targetIn(schedule, date);
  if (aim === null) {
    fail(`No Daily Puzzle scheduled for ${date}. Pass --rhymeKey to add against a key directly.`);
  }
  return aim;
}
