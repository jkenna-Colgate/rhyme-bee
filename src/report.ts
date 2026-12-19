/**
 * The shape every untrusted-body validator shares (an Appeal, a feedback note): a
 * result that cannot come out half-built, and a refusal of unexpected fields.
 * What each field must be stays with the caller.
 */

/** An untrusted report that did not validate, with the reason the sender can be shown. */
export interface Refused {
  ok: false;
  error: string;
}

/** Build a refusal. Assignable to any `Validated<Key, T>` — it never needs `T`. */
export function refuse(error: string): Refused {
  return { ok: false, error };
}

/** The value under `Key` (each caller's own name, kept literal) or a `Refused`; never a half-built value. */
export type Validated<Key extends string, T> = ({ ok: true } & Record<Key, T>) | Refused;

/** An unrecognised field means the sender is not the game, so the whole report is refused rather than trimmed. */
export function hasOnlyFields(
  report: Record<string, unknown>,
  allowed: ReadonlySet<string>,
): boolean {
  for (const field of Object.keys(report)) {
    if (!allowed.has(field)) return false;
  }
  return true;
}
