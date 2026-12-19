/**
 * Shares a Rank: into the native share sheet where there is one, onto the
 * clipboard otherwise, and says which. The browser's capabilities arrive as
 * arguments so both paths are testable. It sees only a Rank's label and the
 * ladder, so sharing can neither alter a Session nor disclose an Answer.
 */

import type { LadderRank } from "../../../src/scoring.ts";
import { shareTargetFor } from "./shareTargets.ts";

/** Narrower than the engine's `Rank` on purpose: the Score is out of reach. */
export interface ShareableRank {
  label: string;
}

/** Pass `navigator.share` and `navigator.clipboard.writeText` bound, leaving out whichever is missing. */
export interface ShareContext {
  /** Where this build is served from, for the absolute URL the card needs. */
  origin: string;
  /** The Rank ladder the player's Rank came from. */
  ladder: LadderRank[];
  /** The native share sheet, where the browser has one. */
  share?: (data: { url: string }) => Promise<void>;
  /** Writing to the clipboard, the fallback where it does not. */
  copy?: (text: string) => Promise<void>;
}

/**
 * `dismissed` is not `failed`: backing out of the sheet was the player's choice.
 * A failure is a value, not a throw, so a refused clipboard cannot crash a Puzzle.
 */
export type ShareOutcome = "shared" | "copied" | "dismissed" | "failed";

/** A Rank the ladder does not hold has no page, so nothing is sent. */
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
      // unfurling it at all — which would send the claim without the badge.
      await share({ url: target.url });
      return "shared";
    } catch (error) {
      // A cancelled sheet rejects like a failure and is not one.
      if (isAbort(error)) return "dismissed";
      // Anything else — a share sheet the browser advertised and then refused —
      // still leaves the clipboard worth trying, so the player is left with the
      // link rather than with nothing.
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
