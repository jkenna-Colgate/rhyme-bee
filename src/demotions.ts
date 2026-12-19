/**
 * The committed demotion list, the human override for the wordhood gate (ADR-0009,
 * ADR-0011 amended). The upstream word list carries names (`heinz`, `algiers`) and
 * the gate tests wordhood before name-hood, and both upstream lists are
 * regenerable, so the correction lives here.
 *
 *   algiers proper-noun       # a name, rejected as a Proper Noun
 *   lbs     not-a-known-word  # junk with wordhood, rejected as a non-word
 *
 * The second column is the rejection the player receives. Hand-curated, never a
 * rule over the names data, which shares thousands of ordinary words (`heart`).
 */

import { normaliseWord } from "./cmudict.ts";

/** The rejection a demoted word will earn — the file's second column. */
export type DemotionReason = "proper-noun" | "not-a-known-word";

/** In the demote gesture's order; the parser, the write route and the day view's buttons all check against it. */
export const DEMOTION_REASONS: readonly DemotionReason[] = ["proper-noun", "not-a-known-word"];

/** True when `value` names one of the two reasons this file recognises. */
export function isDemotionReason(value: string): value is DemotionReason {
  return (DEMOTION_REASONS as readonly string[]).includes(value);
}

export interface Demotion {
  word: string;
  reason: DemotionReason;
}

/** A demotion as applied, so a stale entry can be pruned rather than kept forever. */
export interface AppliedDemotion extends Demotion {
  /** True if the upstream word list really did hold the word this build. */
  hadWordhood: boolean;
}

/** The part of the index build's data this stage touches. Both are mutated. */
export interface DemotionTarget {
  /** The wordhood gate: a demoted word is removed from it. */
  words: Set<string>;
  /** Proper nouns: a demoted *name* is added, so its rejection is labelled. */
  names: Set<string>;
}

/**
 * One newline-terminated line, the word normalised. One space between columns,
 * since an appended line cannot know where the hand-aligned columns sit; the
 * parser splits on any whitespace, so both read back alike.
 */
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

/**
 * Each entry withdraws wordhood, and a `proper-noun` joins the names list so the
 * rejection is labelled. Runs before the supplement, so its rule against
 * laundering a name into a word (ADR-0009) covers demoted names too.
 */
export function applyDemotions(text: string, target: DemotionTarget): AppliedDemotion[] {
  const applied: AppliedDemotion[] = [];
  for (const { word, reason } of parseDemotions(text)) {
    const hadWordhood = target.words.delete(word);
    if (reason === "proper-noun") target.names.add(word);
    applied.push({ word, reason, hadWordhood });
  }
  return applied;
}
