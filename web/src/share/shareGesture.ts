/** Sees only a Rank's label and the ladder, so sharing can neither alter a Session nor disclose an Answer. */

import type { LadderRank } from "../../../src/scoring.ts";
import { shareTargetFor } from "./shareTargets.ts";

export interface ShareableRank {
  label: string;
}

export interface ShareContext {
  origin: string;
  ladder: LadderRank[];
  share?: (data: { url: string }) => Promise<void>;
  copy?: (text: string) => Promise<void>;
}

/**
 * `dismissed` is not `failed`: backing out of the sheet was the player's choice.
 * A failure is a value, not a throw, so a refused clipboard cannot crash a Puzzle.
 */
export type ShareOutcome = "shared" | "copied" | "dismissed" | "failed";

export async function shareRank(
  rank: ShareableRank,
  context: ShareContext,
): Promise<ShareOutcome> {
  const { origin, ladder, share, copy } = context;
  const target = shareTargetFor(ladder, origin, rank.label);
  if (target === undefined) return "failed";

  if (share !== undefined) {
    try {
      // The bare URL alone. A title and a description belong to the page's own
      // Open Graph metadata, and text accompanying a link can stop a destination
      // unfurling it at all, which would send the claim without the badge.
      await share({ url: target.url });
      return "shared";
    } catch (error) {
      if (isAbort(error)) return "dismissed";
      // A browser can advertise a share sheet and then refuse it, which still
      // leaves the clipboard worth trying.
    }
  }

  if (copy === undefined) return "failed";
  try {
    await copy(target.url);
    return "copied";
  } catch {
    return "failed";
  }
}

/**
 * `AbortError` is the Web Share API's convention. A cancel signalled any other
 * way falls through to the clipboard, the harmless direction to be wrong in.
 */
function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}
