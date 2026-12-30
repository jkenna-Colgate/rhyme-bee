/**
 * Whether Submit's rebuild ran. A failure is not the adds': their readings are
 * already in `data/supplement.csv`, and the editor should rebuild, not retype.
 */
export type RebuildResult = { ok: true } | { ok: false; error: string };
