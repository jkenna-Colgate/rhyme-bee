import type { RhymeKey } from "./phonology.ts";
import type { SeedWord } from "./rhymeIndex.ts";
import { appealedVerdict, type AppealedVerdict, type Verdict } from "./verdict.ts";

export interface AppealReport {
  word: string;
  seedWord: string;
  seedRhymeKey: RhymeKey;
  reason: AppealedVerdict;
  engineRespelling: string | null;
}

export function appealReport(seed: SeedWord, word: string, verdict: Verdict): AppealReport | null {
  const reason = appealedVerdict(verdict);
  if (reason === null) return null;
  return {
    word,
    seedWord: seed.word,
    seedRhymeKey: seed.rhymeKey,
    reason,
    engineRespelling: ("respelling" in verdict ? verdict.respelling : null) ?? null,
  };
}
