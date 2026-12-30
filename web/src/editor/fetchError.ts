export function errorIn(body: unknown): string | null {
  if (typeof body !== "object" || body === null) return null;
  const { error } = body as { error?: unknown };
  return typeof error === "string" ? error : null;
}

/** The default suits a write route that validates the whole request before writing. */
export function endpointFailure(cause: unknown, endpoint: string, aftermath: string | null = "Nothing was written."): string {
  const tail = aftermath === null ? "" : ` ${aftermath}`;
  return cause instanceof Error
    ? `${cause.message} — is the dev server still running?${tail}`
    : `The ${endpoint} endpoint could not be reached.${tail}`;
}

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
