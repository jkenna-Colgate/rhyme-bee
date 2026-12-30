/**
 * Never touches play: the load's sends wait for the index and for idle time, and
 * every failure is swallowed (ADR-0019). The ledger has a key of its own, so that it
 * never needs a bump of the snapshot's `VERSION`, which would discard every stored
 * Session, history and in-progress alike.
 */

import { localCalendarDate } from "../../src/schedule.ts";
import { recordFromBody, SESSION_ID_SHAPE, type SessionRecord } from "../../src/sessionRecord.ts";
import { readSnapshot, snapshotDateOf } from "../../src/sessionSnapshot.ts";
import { SESSION_RECORD_PATH } from "./endpoints.ts";

export const RECORD_LEDGER_KEY = "rhyme-bee:session-records";

/** Any method may throw. */
export interface RecordStorage {
  keys(): string[];
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** True only when the route accepted the record; may throw. */
export type PostRecord = (body: string, init: { keepalive: boolean }) => Promise<boolean>;

export interface SenderOptions {
  enabled: boolean;
  storage: RecordStorage;
  post: PostRecord;
  today: () => string;
  indexHash: string;
  /** 32 lower-case hex digits. */
  newId: () => string;
}

export interface SessionRecordSender {
  /**
   * `load` sends one at a time and stops at the first refusal, at the limiter's
   * pace; `hide` sends everything at once, since nothing can wait after it.
   */
  flush(moment: "load" | "hide"): Promise<void>;
}

interface LedgerEntry {
  id: string;
  /** What the route last accepted, or absent when it has accepted nothing yet. */
  sent?: { submissions: number; ended: boolean };
}

type Ledger = Record<string, LedgerEntry>;

function readLedger(storage: RecordStorage): Ledger {
  let value: unknown;
  try {
    value = JSON.parse(storage.get(RECORD_LEDGER_KEY) ?? "{}");
  } catch {
    return {};
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const ledger: Ledger = {};
  for (const [date, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw !== "object" || raw === null) continue;
    const entry = raw as Partial<LedgerEntry>;
    if (typeof entry.id !== "string" || !SESSION_ID_SHAPE.test(entry.id)) continue;
    const sent = entry.sent;
    ledger[date] =
      typeof sent === "object" &&
      sent !== null &&
      typeof sent.submissions === "number" &&
      typeof sent.ended === "boolean"
        ? { id: entry.id, sent: { submissions: sent.submissions, ended: sent.ended } }
        : { id: entry.id };
  }
  return ledger;
}

export function createSessionRecordSender(options: SenderOptions): SessionRecordSender {
  const { storage } = options;
  /** Dates with a send in flight, so a hide during the load's run sends nothing twice. */
  const inFlight = new Set<string>();

  function writeLedger(ledger: Ledger): void {
    storage.set(RECORD_LEDGER_KEY, JSON.stringify(ledger));
  }

  /** Today's first, and then newest first. */
  function owed(): SessionRecord[] {
    const ledger = readLedger(storage);
    const today = options.today();
    const records: SessionRecord[] = [];
    let changed = false;

    for (const key of storage.keys()) {
      const date = snapshotDateOf(key);
      if (date === null || inFlight.has(date)) continue;
      const stored = readSnapshot(storage.get(key));
      if (stored === null || stored.date !== date) continue;

      const entry = ledger[date];
      const sent = entry?.sent;
      if (sent && sent.submissions === stored.submissions.length && sent.ended === stored.ended) {
        continue;
      }

      const id = entry?.id ?? options.newId();
      const body = {
        id,
        date,
        seed: { word: stored.seed.word, rhymeKey: stored.seed.rhymeKey },
        submissions: stored.submissions,
        ended: stored.ended,
        ...(date === today ? { indexHash: options.indexHash } : {}),
      };
      // What the route would refuse is not sent at all: it would be refused on
      // every visit for ever, spending the limiter's budget on nothing.
      const checked = recordFromBody(body);
      if (!checked.ok) continue;

      if (entry === undefined) {
        ledger[date] = { id };
        changed = true;
      }
      records.push(checked.record);
    }

    // The id is written down before anything is sent, so a send whose response
    // never arrives is resent under the same id and overwrites, never duplicates.
    if (changed) writeLedger(ledger);
    return records.sort((a, b) =>
      a.date === today ? -1 : b.date === today ? 1 : b.date.localeCompare(a.date),
    );
  }

  async function send(record: SessionRecord, keepalive: boolean): Promise<boolean> {
    inFlight.add(record.date);
    try {
      const accepted = await options.post(JSON.stringify(record), { keepalive });
      if (accepted) {
        const ledger = readLedger(storage);
        ledger[record.date] = {
          id: record.id,
          sent: { submissions: record.submissions.length, ended: record.ended },
        };
        writeLedger(ledger);
      }
      return accepted;
    } catch {
      return false;
    } finally {
      inFlight.delete(record.date);
    }
  }

  return {
    async flush(moment) {
      if (!options.enabled) return;
      try {
        const records = owed();
        if (moment === "hide") {
          await Promise.all(records.map((record) => send(record, true)));
          return;
        }
        // Without keepalive: keepalive bodies share a 64 KB in-flight budget,
        // which a history this long would exceed, and the page is not going away.
        for (const record of records) {
          if (!(await send(record, false))) return;
        }
      } catch {
        // Storage blocked or full. A failed record costs the player nothing.
      }
    },
  };
}

const browserStorage: RecordStorage = {
  keys() {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key !== null) keys.push(key);
    }
    return keys;
  },
  get: (key) => window.localStorage.getItem(key),
  set: (key, value) => window.localStorage.setItem(key, value),
};

/** `keepalive` lets a hide's send outlive the page. Not `sendBeacon`, which reports no response. */
const postRecord: PostRecord = async (body, { keepalive }) => {
  const response = await fetch(SESSION_RECORD_PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive,
  });
  return response.ok;
};

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function afterIndexLoad(
  indexLoad: Promise<unknown>,
  idle: (run: () => void) => void,
): Promise<void> {
  await indexLoad.catch(() => undefined);
  await new Promise<void>((resolve) => idle(resolve));
}

function browserIdle(run: () => void): void {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => run(), { timeout: 5000 });
  } else {
    setTimeout(run, 1000);
  }
}

export function startSessionRecords(indexLoad: Promise<unknown>): void {
  // A dev build is where the maintainer plays after reading the day's Answers,
  // and those Sessions would inflate the figure with no way to pick them out.
  if (!import.meta.env.PROD) return;
  const sender = createSessionRecordSender({
    enabled: true,
    storage: browserStorage,
    post: postRecord,
    today: () => localCalendarDate(),
    indexHash: __INDEX_HASH__,
    newId: randomId,
  });

  void afterIndexLoad(indexLoad, browserIdle).then(() => sender.flush("load"));
  const onHide = () => {
    if (document.visibilityState === "hidden") void sender.flush("hide");
  };
  document.addEventListener("visibilitychange", onHide);
  // Safari does not always fire `visibilitychange` when a tab is closed.
  window.addEventListener("pagehide", () => void sender.flush("hide"));
}
