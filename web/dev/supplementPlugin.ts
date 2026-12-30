/**
 * Deployed, this path is `web/worker/appealRoute.ts`. The Editor's Pass posts its disagreements
 * here too, in the same shape.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { candidateFromReport, type SupplementCandidate } from "../../src/supplementCandidate.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { APPEAL_PATH } from "../src/endpoints.ts";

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

export interface SupplementDeps {
  append: (candidate: SupplementCandidate) => void;
}

/**
 * A non-`POST` falls through to `next()`, unlike the editor routes and the deployed route's 405. A
 * test pins the divergence, so changing it is a decision.
 */
export function supplementHandler(deps: SupplementDeps) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    if (req.method !== "POST") return next();
    void (async () => {
      try {
        const report = candidateFromReport(await readJson(req), new Date().toISOString());
        if (!report.ok) {
          return sendJson(res, 400, { error: report.error });
        }
        deps.append(report.candidate);
        sendJson(res, 201, { word: report.candidate.word });
      } catch (error) {
        sendJson(res, 500, {
          error: error instanceof Error ? error.message : "Failed to queue candidate.",
        });
      }
    })();
  };
}

export function supplementPlugin(data: DataFiles): Plugin {
  return {
    name: "rhyme-bee-supplement-candidate",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use(
        APPEAL_PATH,
        supplementHandler({ append: (candidate) => data.appeals.append([candidate]) }),
      );
    },
  };
}
