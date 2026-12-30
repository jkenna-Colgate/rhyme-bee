/** `error` can be shown to the sender. */
export interface Refused {
  ok: false;
  error: string;
}

export function refuse(error: string): Refused {
  return { ok: false, error };
}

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
