/** On a failure the readings are already in `data/supplement.csv`, so the editor should rebuild and not retype. */
export type RebuildResult = { ok: true } | { ok: false; error: string };
