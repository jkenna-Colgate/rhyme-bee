/**
 * The dev half of the Appeal path (`apply: "serve"`): appends a should-have-counted
 * report to `data/supplement-candidates.jsonl`. The deployed Worker route in
 * `web/worker/appealRoute.ts` answers the same path for players, and both
 * validate with `src/supplementCandidate.ts`. The Editor's Pass posts its
 * disagreements here too, in the same shape.
 *
 * The append is injected so a test never writes the maintainer's queue. The
 * timestamp is the endpoint's to set, so the clock is not.
 */

import { appendFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { candidateFromReport, serialiseCandidate } from "../src/supplementCandidate.ts";
import { APPEAL_PATH } from "./src/endpoints.ts";

const rootDir = dirname(fileURLToPath(import.meta.url));
const QUEUE_PATH = resolve(rootDir, "../data/supplement-candidates.jsonl");

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Malformed request body."));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

/** One append and no read: the queue is judged offline and never shown back. */
export interface SupplementDeps {
  append: (line: string) => Promise<void>;
}

/**
 * A non-`POST` falls through to `next()`, unlike the editor routes and the
 * deployed route's 405. A test pins the divergence, so changing it is a decision.
 */
export function supplementHandler(deps: SupplementDeps) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (req.method !== "POST") return next();
    void (async () => {
      try {
        // The deployed Worker's validation, so dev is no more forgiving than production.
        const report = candidateFromReport(await readJson(req), new Date().toISOString());
        if (!report.ok) {
          return sendJson(res, 400, { error: report.error });
        }
        await deps.append(serialiseCandidate(report.candidate));
        sendJson(res, 201, { word: report.candidate.word });
      } catch (error) {
        sendJson(res, 500, {
          error: error instanceof Error ? error.message : "Failed to queue candidate.",
        });
      }
    })();
  };
}

export function supplementPlugin(): Plugin {
  return {
    name: "rhyme-bee-supplement-candidate",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(
        APPEAL_PATH,
        supplementHandler({
          append: async (line) => {
            await mkdir(dirname(QUEUE_PATH), { recursive: true });
            await appendFile(QUEUE_PATH, line, "utf8");
          },
        }),
      );
    },
  };
}
