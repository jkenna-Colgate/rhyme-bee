/** What a thrown thing has to say for itself. */
export function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
