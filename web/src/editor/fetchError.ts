/**
 * Reading a fetch back into a value or a sentence, for every Editor's Pass hook.
 * Every route, including the supplement-candidate one, refuses with
 * `{ error: string }`. Each hook keeps its own staleness guard and setters,
 * which differ too much to share.
 */

/** The sentence the endpoint sent, when it sent one. */
export function errorIn(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const { error } = body as { error?: unknown };
  return typeof error === "string" ? error : null;
}

/**
 * What to show when a route could not be reached at all. The default aftermath
 * is true only of a write route that validates the whole request before writing;
 * a read passes `null`.
 */
export function endpointFailure(cause: unknown, endpoint: string, aftermath: string | null = "Nothing was written."): string {
  const tail = aftermath === null ? "" : ` ${aftermath}`;
  return cause instanceof Error
    ? `${cause.message} — is the dev server still running?${tail}`
    : `The ${endpoint} endpoint could not be reached.${tail}`;
}

/** A response sorted into a value or a sentence. The body is parsed on a non-2xx too, since it carries the reason. */
export async function readEndpointResponse<T>(
  response: Response,
  name: string,
): Promise<{ ok: true; body: T } | { ok: false; error: string }> {
  const body: unknown = await response.json();
  if (!response.ok) {
    return { ok: false, error: errorIn(body) ?? `The ${name} endpoint answered ${response.status}.` };
  }
  return { ok: true, body: body as T };
}
