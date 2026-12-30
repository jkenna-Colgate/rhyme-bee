/**
 * The Candidate Queue's second section as the browser selects it: the deferred
 * readings, and the proposal an approve card is drawn over. Every state was
 * derived in Node; the proposal is `honestReading`'s, so there is one approval path.
 */

import type { CandidateQueueReadout } from "../../../scripts/editor/editorCandidates.ts";
import {
  isDeferralOutstanding,
  NO_DEFERRALS,
  type DeferredSection,
  type ReadDeferral,
} from "../../../scripts/editor/editorDeferred.ts";
import type { CorrectionProposal } from "../../../scripts/editor/correctionOutcome.ts";
import { honestReading } from "./correction.ts";

/** Total, never null: unloaded, failed and empty all render as an empty section. */
export function deferredReadings(queue: CandidateQueueReadout | null): DeferredSection {
  return queue?.deferred ?? NO_DEFERRALS;
}

/** Re-exported so a view asks one module about one section. */
export { isDeferralOutstanding };

/** The proposal for a `proposed` deferral, or `null`: an unreachable agent proposed nothing and an answered one is written. */
export function proposalFor(deferral: ReadDeferral): CorrectionProposal | null {
  if (deferral.state !== "proposed") return null;
  return honestReading(deferral.word, deferral.rhymeKey, deferral.proposed);
}
