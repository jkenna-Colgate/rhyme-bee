/**
 * Writes a Session Record to the Appeals bucket under its own prefix
 * (ADR-0019). `src/sessionRecord.ts` owns the shape, the validation and the key,
 * so a Session sent again as it grows overwrites its earlier copy. No request
 * header reaches the bucket: a record must not link to its player.
 */

import {
  MAX_RECORD_BYTES,
  recordFromBody,
  serialiseSessionRecord,
  sessionRecordKey,
} from "../../src/sessionRecord.ts";
import { json, readReport } from "./http.ts";
import type { Env } from "./env.ts";

export async function handleSessionRecord(request: Request, env: Env): Promise<Response> {
  const outcome = await readReport(request, {
    maxBytes: MAX_RECORD_BYTES,
    limiter: env.SESSION_RECORD_LIMITER,
    method: "Send a Session Record with POST.",
    tooLarge: "That Session Record is too large.",
    notJson: "That Session Record is not JSON.",
    limited: "Too many Session Records just now.",
    validate: recordFromBody,
  });
  if (!outcome.ok) return outcome.response;
  const { record } = outcome.report;

  try {
    await env.APPEAL_QUEUE.put(sessionRecordKey(record), serialiseSessionRecord(record), {
      httpMetadata: { contentType: "application/json" },
    });
  } catch {
    // Whatever R2 said stays here: it can carry a bucket name or a signed URL.
    return json(500, { error: "Could not record that Session." });
  }

  return json(201, {});
}
