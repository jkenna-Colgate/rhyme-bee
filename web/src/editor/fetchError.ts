/**
 * Reading a fetch back into either a value or a message, shared by all six of
 * the Editor's Pass hooks: `useDayReadout.ts`, `useTierPicker.ts`,
 * `useDemoter.ts`, `useAdder.ts`, `useEditorStatus.ts` and
 * `useDisagreement.ts`.
 *
 * Five of the six talk to `/api/editor/*`. The sixth does not: recording a
 * disagreement posts to the supplement-candidate endpoint (#163) — the path a
 * player's Appeal also reaches — because the record it writes is a Candidate
 * and that queue already exists, the point of that slice being to introduce no
 * endpoint of its own. It shares these helpers anyway, and for the reason they
 * were extracted rather than by coincidence: that endpoint refuses in the same
 * `{ error: string }` shape, from `src/supplementCandidate.ts`'s own sentence.
 *
 * `errorIn` is identical wherever it is called: every route answers a refusal
 * with `sendJson`'s `{ error: string }` shape (`web/editorTransport.ts`), and
 * reading that shape back is the same question regardless of which route asked
 * it — a day, a Tier verdict, a demotion, an add, the status read or a
 * Candidate.
 *
 * `readEndpointResponse` is the ok-check built on top of it: parse the body,
 * and on a non-2xx status turn it into the one sentence every hook then hands
 * to `setError` — `errorIn(body) ?? \`The ${name} endpoint answered
 * ${response.status}.\`` — which was five copies of the same three lines when
 * it was extracted (#162), one per hook, and is six now that the disagreement
 * recorder is written against it. It stops there rather than reaching further up
 * into the surrounding `try`: what comes before it (a staleness guard some
 * hooks apply and others do not, because only the ones fetching in an effect
 * that can be superseded need one) and what comes after it on success (which
 * setter a hook calls, and whether it also clears a previous error) are
 * different in every hook and would need a parameter each to unify — at which
 * point the function is not shorter than the call sites it replaced, only more
 * indirect than they were.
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

/**
 * A response's body, read as JSON and sorted into the two shapes every one of
 * the six hooks then does the same thing with: a value to use, or a sentence
 * to show. The body is parsed unconditionally, on a non-2xx response as much
 * as on a 2xx one, because the refusal shape carries the reason in the body —
 * `errorIn` cannot read a body it never gets handed.
 */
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
