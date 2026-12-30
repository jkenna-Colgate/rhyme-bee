import { normaliseWord } from "./cmudict.ts";

export type DemotionReason = "proper-noun" | "not-a-known-word";

/** In the demote gesture's order. */
export const DEMOTION_REASONS: readonly DemotionReason[] = ["proper-noun", "not-a-known-word"];

export function isDemotionReason(value: string): value is DemotionReason {
  return (DEMOTION_REASONS as readonly string[]).includes(value);
}

export interface Demotion {
  word: string;
  reason: DemotionReason;
}

export interface AppliedDemotion extends Demotion {
  /** False for a stale entry: the upstream word list no longer holds the word, so it can be pruned. */
  hadWordhood: boolean;
}

export interface DemotionTarget {
  words: Set<string>;
  names: Set<string>;
}

export function serialiseDemotion(demotion: Demotion): string {
  return `${normaliseWord(demotion.word)} ${demotion.reason}\n`;
}

/** A missing or unknown reason throws: a typo here would silently leave a name in play. */
export function parseDemotions(text: string): Demotion[] {
  const out: Demotion[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split("#")[0]!.trim();
    if (line === "") continue;
    const [word, reason, ...rest] = line.split(/\s+/);
    if (reason === undefined || rest.length > 0 || !isDemotionReason(reason)) {
      throw new Error(
        `Demotion "${line}": expected "<word> ${DEMOTION_REASONS.join("|")}" — the reason ` +
          `is the verdict the player receives, so it is not optional.`,
      );
    }
    out.push({ word: normaliseWord(word!), reason });
  }
  return out;
}

/** Runs before the supplement, so its rule against laundering a name into a word (ADR-0009) covers demoted names too. */
export function applyDemotions(text: string, target: DemotionTarget): AppliedDemotion[] {
  const applied: AppliedDemotion[] = [];
  for (const { word, reason } of parseDemotions(text)) {
    const hadWordhood = target.words.delete(word);
    if (reason === "proper-noun") target.names.add(word);
    applied.push({ word, reason, hadWordhood });
  }
  return applied;
}
