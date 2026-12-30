import type { RateLimiter } from "./env.ts";

export function json(
  status: number,
  payload: unknown,
  headers?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

/** `null` for a body over the cap or absent. `Content-Length` is an early hint, never trusted. */
export async function readCappedBody(
  request: Request,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (request.body === null) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

interface Refused {
  ok: false;
  error: string;
}

export interface ReportMessages {
  method: string;
  tooLarge: string;
  notJson: string;
  limited: string;
}

/**
 * The client IP, never stored or logged. Requests without it did not come
 * through the edge and share one key, rather than skipping the limit.
 */
function limitKey(request: Request): string {
  return request.headers.get("CF-Connecting-IP") ?? "unattributed";
}

/** Refuses a wrong method or a caller over budget before reading the body, so a flood costs nothing to refuse. */
export async function readReport<Report extends { ok: true } | Refused>(
  request: Request,
  config: ReportMessages & {
    maxBytes: number;
    limiter: RateLimiter;
    validate: (body: unknown) => Report;
  },
): Promise<{ ok: true; report: Exclude<Report, Refused> } | { ok: false; response: Response }> {
  if (request.method !== "POST") {
    return { ok: false, response: json(405, { error: config.method }, { Allow: "POST" }) };
  }

  const { success } = await config.limiter.limit({ key: limitKey(request) });
  if (!success) return { ok: false, response: json(429, { error: config.limited }) };

  const body = await readCappedBody(request, config.maxBytes);
  if (body === null) return { ok: false, response: json(413, { error: config.tooLarge }) };

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, response: json(400, { error: config.notJson }) };
  }

  const result = config.validate(parsed);
  if (!result.ok) {
    return { ok: false, response: json(400, { error: (result as Refused).error }) };
  }
  return { ok: true, report: result as Exclude<Report, Refused> };
}
