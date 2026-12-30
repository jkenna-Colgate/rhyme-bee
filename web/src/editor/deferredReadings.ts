import type { CandidateQueueReadout } from "../../../scripts/editor/editorCandidates.ts";
import {
  isDeferralOutstanding,
  NO_DEFERRALS,
  type DeferredSection,
  type ReadDeferral,
} from "../../../scripts/editor/editorDeferred.ts";
import type { CorrectionProposal } from "../../../scripts/editor/correctionOutcome.ts";
import { honestReading } from "./correction.ts";

export function deferredReadings(queue: CandidateQueueReadout | null): DeferredSection {
  return queue?.deferred ?? NO_DEFERRALS;
}

export { isDeferralOutstanding };

export function proposalFor(deferral: ReadDeferral): CorrectionProposal | null {
  if (deferral.state !== "proposed") return null;
  return honestReading(deferral.word, deferral.rhymeKey, deferral.proposed);
}
