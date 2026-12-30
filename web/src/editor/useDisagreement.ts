/**
 * `recorded` is what this tab has posted, not a model of the queue: being wrong costs a duplicate
 * line the Judge reads anyway.
 */

import { useCallback, useState } from "react";
import { APPEAL_PATH } from "../endpoints.ts";
import { disagreementKey, type DisagreementFailure, type DisagreementReport } from "./disagreement.ts";
import { endpointFailure, readEndpointResponse } from "./fetchError.ts";

/** The URL's own last segment, so a failure can be traced to the route. */
const ENDPOINT_NAME = "supplement-candidate";

export interface Disagreer {
  recording: string | null;
  recorded: ReadonlySet<string>;
  failure: DisagreementFailure | null;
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
      // Keyed on the endpoint's echo, since the validator normalises the word.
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
