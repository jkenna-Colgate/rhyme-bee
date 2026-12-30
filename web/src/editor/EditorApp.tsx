/**
 * Every hook is held here whichever tab is showing, because `TabPanel` unmounts what is hidden: a
 * paste or a half-typed add kept inside its panel would be lost on a switch.
 */

import { useEffect, useMemo, useState } from "react";
import type { ReadCandidate } from "../../../scripts/editor/editorCandidates.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import { useAdder } from "./useAdder.ts";
import { useCandidateQueue } from "./useCandidateQueue.ts";
import { useCorrector } from "./useCorrector.ts";
import { useDayReadout } from "./useDayReadout.ts";
import { useDecliner } from "./useDecliner.ts";
import { useDemoter } from "./useDemoter.ts";
import { useDisagreement } from "./useDisagreement.ts";
import { useEditorStatus } from "./useEditorStatus.ts";
import { usePastedList } from "./usePastedList.ts";
import { useTierPicker } from "./useTierPicker.ts";
import { isDemotionDecline, type DeclineChoice } from "./decline.ts";
import { demotedWords } from "./demote.ts";
import { CandidateQueueView, type CandidateActs } from "./CandidateQueueView.tsx";
import { DayReadoutView, DemoteBanner } from "./DayReadoutView.tsx";
import { EditorTabs, TabPanel, type EditorTab } from "./EditorTabs.tsx";
import { PastedListView } from "./PastedListView.tsx";
import { StatusView } from "./StatusView.tsx";

export function EditorApp() {
  const { readout, loading, error, goTo, show } = useDayReadout();
  const day = readout?.date ?? null;
  const picker = useTierPicker(day);
  const demoter = useDemoter(day);
  const decliner = useDecliner(day);
  const adder = useAdder(show, day);
  const disagreer = useDisagreement();
  const { status, error: statusError, refresh } = useEditorStatus();
  const candidates = useCandidateQueue();
  const corrector = useCorrector();
  // The demotion list goes in because the evidence route applies no demotions.
  const demoted = useMemo(() => demotedWords(demoter.state?.standing ?? []), [demoter.state]);
  const paste = usePastedList(readout, adder.result, demoted);

  // Each result is a fresh object only on an accepted write. A new write route adds its result
  // here. The disagreement recorder is missing, so its Candidate shows on the queue only after the
  // next write or a reload.
  const refreshQueue = candidates.refresh;
  useEffect(() => {
    if (
      picker.recorded === null &&
      demoter.recorded === null &&
      adder.result === null &&
      decliner.recorded === null &&
      corrector.result === null
    ) {
      return;
    }
    refresh();
    refreshQueue();
  }, [
    picker.recorded,
    demoter.recorded,
    adder.result,
    decliner.recorded,
    corrector.result,
    refresh,
    refreshQueue,
  ]);

  const declinePair = (word: string, rhymeKey: RhymeKey, choice: DeclineChoice) => {
    if (isDemotionDecline(choice)) {
      // One demotion path in the tool, so nothing goes to the Declines file.
      void demoter.demote(word, choice);
      return;
    }
    void decliner.decline(word, rhymeKey);
  };
  const declineCandidate = (candidate: ReadCandidate, choice: DeclineChoice) =>
    declinePair(candidate.word, candidate.candidate.seedRhymeKey, choice);

  /** An add here aims at the Candidate's own Rhyme Key, since most belong to no scheduled day. */
  const queueActs: CandidateActs = {
    onAdd: (candidate) =>
      adder.queueWord(candidate.word, { kind: "key", rhymeKey: candidate.candidate.seedRhymeKey }, true),
    onDecline: declineCandidate,
    onDeclineUnconfirmed: (line, choice) => declinePair(line.word, line.rhymeKey, choice),
    // A bare line may be a Batch's, which nobody Appealed.
    onConfirmByAdd: (listed, appealed) =>
      adder.queueWord(listed.line.word, { kind: "key", rhymeKey: listed.line.rhymeKey }, appealed),
    writing: decliner.writing ?? demoter.writing,
    corrector,
    // Not flagged as from a Candidate: nobody Appealed a deferred reading, and the flag writes into
    // the supplement that a player did.
    onRetry: (deferral) =>
      adder.queueWord(deferral.word, { kind: "key", rhymeKey: deferral.rhymeKey }),
  };

  /** An add here keeps the day's aim, so it joins the typed queue rather than clashing. */
  const dayActs: CandidateActs = {
    ...queueActs,
    onAdd: (candidate) => {
      if (day !== null) adder.queueWord(candidate.word, { kind: "day", date: day }, true);
    },
    onConfirmByAdd: (listed, appealed) => {
      if (day !== null) adder.queueWord(listed.line.word, { kind: "day", date: day }, appealed);
    },
  };
  // The typed date must win over the readout's: a date field fires a change per complete segment,
  // so a readout-driven value snaps the other segments back (typing 2027-06-01 over 2026-08-09
  // landed on 2026-07-09).
  const [typed, setTyped] = useState("");

  const [tab, setTab] = useState<EditorTab>("day");

  return (
    <main className="editor">
      <header className="editor-head">
        <h1>Editor’s Pass</h1>
        <label className="editor-jump">
          Day
          <input
            type="date"
            value={typed === "" ? readout?.date ?? "" : typed}
            onChange={(event) => {
              setTyped(event.target.value);
              if (event.target.value !== "") goTo(event.target.value);
            }}
          />
        </label>
      </header>

      {error !== null && <section className="editor-alarm">{error}</section>}

      <DemoteBanner demoter={demoter} />

      {decliner.error !== null && <p className="editor-write-failed">{decliner.error}</p>}

      <EditorTabs selected={tab} onSelect={setTab} />

      <TabPanel tab="day" selected={tab}>
        {readout !== null && (
          <div className={loading ? "editor-body editor-loading" : "editor-body"}>
            <DayReadoutView
              readout={readout}
              picker={picker}
              demoter={demoter}
              adder={adder}
              disagreer={disagreer}
              status={status}
              candidates={candidates.queue}
              candidateActs={dayActs}
            />
          </div>
        )}

        {readout === null && loading && <p className="editor-muted">Reading the day…</p>}
      </TabPanel>

      <TabPanel tab="paste" selected={tab}>
        <div className={loading ? "editor-body editor-loading" : "editor-body"}>
          <PastedListView readout={readout} paste={paste} adder={adder} demoter={demoter} />
        </div>
      </TabPanel>

      <TabPanel tab="queue" selected={tab}>
        <CandidateQueueView
          queue={candidates.queue}
          error={candidates.error}
          loading={candidates.loading}
          acts={queueActs}
        />
      </TabPanel>

      <TabPanel tab="status" selected={tab}>
        <StatusView status={status} error={statusError} />
      </TabPanel>
    </main>
  );
}
