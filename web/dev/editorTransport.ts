/**
 * The transport the Editor's Pass routes share: a JSON reply, and a body read
 * under a cap. Each route declares its own cap, sized to what it carries, and
 * its own word shape, so changing what one route accepts never changes another.
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { message } from "../../scripts/editor/errorMessage.ts";

export function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

/**
 * Answer 500 with `prefix`, then the cause whole. The causes already name their
 * file and remedy, and relaying them is safe only because the reader is the
 * maintainer and the paths are their own. Routes whose causes quote absolute
 * paths (status, the add route's staleness read) must not call this.
 */
export function relayCause(res: ServerResponse, prefix: string, error: unknown): void {
  sendJson(res, 500, { error: `${prefix}: ${message(error)}` });
}

/**
 * Refuses anything over `cap` as the bytes arrive; `Content-Length` is an early
 * hint, never trusted. `null` means the refusal is already sent.
 */
export function readCappedBody(
  req: IncomingMessage,
  res: ServerResponse,
  cap: number,
): Promise<string | null> {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > cap) {
    sendJson(res, 413, { error: "That request is too large." });
    return Promise.resolve(null);
  }

  return new Promise((settle) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > cap) {
        req.destroy();
        sendJson(res, 413, { error: "That request is too large." });
        settle(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => settle(size > cap ? null : Buffer.concat(chunks).toString("utf8")));
    // A connection that broke mid-body is not a request to answer, and the
    // response went with it: settle so nothing is left pending.
    req.on("error", () => settle(null));
  });
}
