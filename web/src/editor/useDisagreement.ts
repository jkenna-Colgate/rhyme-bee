/**
 * The one click that records a disagreement. There is no read: the queue is
 * append-only and moves nothing on the day. `recorded` is what this tab has
 * posted, keyed by `disagreementKey`, not a model of the queue; being wrong costs
 * a duplicate line the Judge reads anyway. A failure is loud and carries its Seed
 * Word. The sentences say supplement-candidate, never Appeal, which is a
 * player's act.
 */

import { useCallback, useState } from "react";
import { APPEAL_PATH } from "../endpoints.ts";
import { disagreementKey, type DisagreementFailure, type DisagreementReport } from "./disagreement.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

/** The URL's own last segment, so a failure can be traced to the route. */
const ENDPOINT_NAME = "supplement-candidate";

export interface Disagreer {
  /** The word being written, so the button that was clicked can say so. */
  recording: string | null;
  /** The disagreements this tab has recorded, by `disagreementKey`. */
  recorded: ReadonlySet<string>;
  /** A post the endpoint refused, or one that never reached it, and its Seed Word. */
  failure: DisagreementFailure | null;
  /** Record one disagreement. Resolves once the queue has it. */
  record: (report: DisagreementReport) => Promise<void>;
}

export function useDisagreement(): Disagreer {
  const [recording, setRecording] = useState<string | null>(null);
  const [recorded, setRecorded] = useState<ReadonlySet<string>>(() => new Set());
  const [failure, setFailure] = useState<DisagreementFailure | null>(null);

  const record = useCallback(async (report: DisagreementReport) => {
    setRecording(report.word);
    setFailure(null);
    try {
      const response = await fetch(APPEAL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
      });
      const outcome = await readEndpointResponse<{ word: string }>(response, ENDPOINT_NAME);
      if (!outcome.ok) {
        setFailure({ message: outcome.error, seedWord: report.seedWord });
        return;
      }
      // Keyed on the endpoint's echo, since the validator normalises the word;
      // the Seed Word is only in the report.
      setRecorded((held) =>
        new Set(held).add(disagreementKey(outcome.body.word, report.seedWord)),
      );
    } catch (cause) {
      setFailure({ message: endpointFailure(cause, ENDPOINT_NAME), seedWord: report.seedWord });
    } finally {
      setRecording(null);
    }
  }, []);

  return { recording, recorded, failure, record };
}
