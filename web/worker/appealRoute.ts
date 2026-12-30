/**
 * Writes a player's Appeal to object storage for the supplement judge
 * (ADR-0009). It judges nothing (ADR-0013); `src/supplementCandidate.ts` owns
 * the record, the validation and the key. Its refusal sentences are written for
 * a player: in dev the Editor's Pass reaches this path through
 * `web/dev/supplementPlugin.ts` instead.
 */

import {
  candidateFromReport,
  candidateKey,
  serialiseCandidate,
  MAX_REPORT_BYTES,
} from "../../src/supplementCandidate.ts";
import { json, readReport } from "./http.ts";
import type { Env } from "./env.ts";

export async function handleAppeal(request: Request, env: Env): Promise<Response> {
  const outcome = await readReport(request, {
    maxBytes: MAX_REPORT_BYTES,
    limiter: env.APPEAL_LIMITER,
    method: "Send an Appeal with POST.",
    tooLarge: "That report is too large.",
    notJson: "That report is not JSON.",
    limited: "Too many Appeals just now. Try again in a minute.",
    validate: (body) => candidateFromReport(body, new Date().toISOString()),
  });
  if (!outcome.ok) return outcome.response;
  const { candidate } = outcome.report;

  try {
    await env.APPEAL_QUEUE.put(candidateKey(candidate), serialiseCandidate(candidate), {
      httpMetadata: { contentType: "application/json" },
    });
  } catch {
    // Whatever R2 said stays here. A caught error can carry a bucket name, an
    // account id or a signed URL, and none of that belongs in a public response.
    return json(500, { error: "Could not record that Appeal." });
  }

  return json(201, { word: candidate.word });
}
