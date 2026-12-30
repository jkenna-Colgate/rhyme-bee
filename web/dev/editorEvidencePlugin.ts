/** `POST` only because a long list does not fit a query string; it writes nothing. */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { parsePrevalenceCsv } from "../../src/pipeline.ts";
import { gatherEvidence, type EvidenceContext } from "../../src/supplementEvidence.ts";
import { pinnedEvidenceContext } from "../../scripts/editor/editorAdd.ts";
import { editorRoute, type EditorRouteSpec } from "./editorRoute.ts";
import { MAX_EVIDENCE_BODY_BYTES, evidenceReadRequest } from "./editorEvidenceRequest.ts";
import { relayCause, sendJson } from "./editorTransport.ts";
import type { DataFiles } from "../../scripts/shared/dataFiles.ts";
import { repoRoot } from "../../scripts/shared/repoRoot.ts";
import type { EvidenceReply, WordFacts } from "../src/editor/evidence.ts";
import { EDITOR_EVIDENCE_PATH } from "../src/endpoints.ts";

/** `context` is called per request, so a reading just written to the supplement counts. */
export interface EditorEvidenceDeps {
  context: () => EvidenceContext;
  prevalence: () => ReadonlyMap<string, number>;
}

export function editorEvidenceHandler(deps: EditorEvidenceDeps) {
  return (_req: IncomingMessage, res: ServerResponse, body: string): void => {
    const asked = evidenceReadRequest(body);
    if (!asked.ok) return sendJson(res, 400, { error: asked.error });

    try {
      const ctx = deps.context();
      const prevalence = deps.prevalence();
      const words: WordFacts[] = asked.words.map((word) => ({
        ...gatherEvidence(word, asked.rhymeKey, ctx),
        knownness: prevalence.get(word) ?? null,
      }));

      const reply: EvidenceReply = { rhymeKey: asked.rhymeKey, words };
      sendJson(res, 200, reply);
    } catch (error) {
      relayCause(res, "Could not read the evidence for those words", error);
    }
  };
}

export function editorEvidenceSpec(deps: EditorEvidenceDeps): EditorRouteSpec {
  return {
    path: EDITOR_EVIDENCE_PATH,
    verbs: ["POST"],
    refusal:
      "Ask what is true of a list of words with POST, naming the Rhyme Key to hold them against. " +
      "Nothing here is written.",
    cap: MAX_EVIDENCE_BODY_BYTES,
    handle: editorEvidenceHandler(deps),
  };
}

/** The pinned norms, not the index, whose prevalence has the Tier overrides merged in. */
let norms: ReadonlyMap<string, number> | null = null;
function measuredPrevalence(): ReadonlyMap<string, number> {
  norms ??= parsePrevalenceCsv(readFileSync(resolve(repoRoot, "data/prevalence.csv"), "utf8"));
  return norms;
}

export function editorEvidencePlugin(data: DataFiles): Plugin {
  return editorRoute(
    editorEvidenceSpec({ context: () => pinnedEvidenceContext(data), prevalence: measuredPrevalence }),
  );
}
