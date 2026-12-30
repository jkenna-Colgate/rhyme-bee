import { useState } from "react";
import { isOutstanding, type ReadCandidate, type ReadUnconfirmedRhyme } from "../../../scripts/editor/editorCandidates.ts";
import type { CandidateQueueReadout, CandidateGroup } from "../../../scripts/editor/editorCandidates.ts";
import type { JudgeRulingRecord } from "../../../src/judgeLanding.ts";
import type { UnconfirmedRhyme } from "../../../src/unconfirmedRhymes.ts";
import type { DeferredSection, ReadDeferral } from "../../../scripts/editor/editorDeferred.ts";
import type { Pronunciation } from "../../../src/phonology.ts";
import {
  DECLINE_CHOICES,
  DECLINE_CONSEQUENCE,
  DECLINE_LABEL,
  declineWrites,
  type DeclineChoice,
} from "./decline.ts";
import { candidatesForDay, cardFor, evidenceFor, offersAdd, suggestedDemotion, unconfirmedForDay } from "./dayCandidates.ts";
import { confirmGesture, confirmProposal, judgeRulingSentence, KNEW_SENTENCE } from "./judgeRuling.ts";
import { deferredReadings, proposalFor } from "./deferredReadings.ts";
import { CorrectionPanel } from "./CorrectionView.tsx";
import type { Corrector } from "./useCorrector.ts";

export interface CandidateActs {
  onAdd?: (candidate: ReadCandidate) => void;
  onDecline?: (candidate: ReadCandidate, choice: DeclineChoice) => void;
  onDeclineUnconfirmed?: (line: UnconfirmedRhyme, choice: DeclineChoice) => void;
  /**
   * For an Unconfirmed Rhyme with no reading and nothing proposed. `appealed`: a Candidate stands
   * behind it.
   */
  onConfirmByAdd?: (listed: ReadUnconfirmedRhyme, appealed: boolean) => void;
  writing?: string | null;
  corrector?: Corrector;
  onRetry?: (deferral: ReadDeferral) => void;
}

export function CandidateQueueView({
  queue,
  error,
  loading,
  acts,
}: {
  queue: CandidateQueueReadout | null;
  error: string | null;
  loading: boolean;
  acts: CandidateActs;
}) {
  return (
    <section className="editor-queue">
      <h2>Candidate Queue</h2>

      {error !== null && <p className="editor-queue-failed">{error}</p>}

      {queue === null && error === null && (
        <p className="editor-muted">{loading ? "Reading the queue…" : "No queue yet."}</p>
      )}

      {queue !== null && (
        <>
          <p className="editor-queue-lede">
            {queue.outstanding} of {queue.total} outstanding, over {queue.groups.length} Rhyme{" "}
            {queue.groups.length === 1 ? "Key" : "Keys"}. <Newest newest={queue.newest} />
          </p>

          {queue.groups.map((group) => (
            <QueueGroup key={group.rhymeKey} group={group} acts={acts} />
          ))}

          <DeferredReadingsView section={deferredReadings(queue)} acts={acts} />
        </>
      )}
    </section>
  );
}

function DeferredReadingsView({
  section,
  acts,
}: {
  section: DeferredSection;
  acts: CandidateActs;
}) {
  return (
    <section className="editor-deferred">
      <h3>
        Readings the agent did not supply{" "}
        <span className="editor-muted">
          {section.entries.length === 0
            ? "— none"
            : `— ${section.outstanding} outstanding of ${section.entries.length}`}
        </span>
      </h3>

      {section.entries.length === 0 ? (
        <p className="editor-muted">
          Nothing deferred: every word the pass has asked an agent for came back with a reading it
          could take.
        </p>
      ) : (
        <ul className="editor-queue-list">
          {section.entries.map((deferral) => (
            <li key={`${deferral.word}-${deferral.rhymeKey}`}>
              <DeferralCardView deferral={deferral} acts={acts} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The retry is offered on `unreached` and nowhere else: an agent that has answered must not be
 * asked again, since a second answer would be a different reading from the one the editor is
 * judging. For the same reason the approve card gets no `ask`.
 */
function DeferralCardView({
  deferral,
  acts,
}: {
  deferral: ReadDeferral;
  acts: CandidateActs;
}) {
  const proposal = proposalFor(deferral);
  const retry = acts.onRetry;

  return (
    <div className={`editor-deferral editor-deferral-${deferral.state}`}>
      <span className="editor-candidate-word">{deferral.word}</span>
      <span className="editor-candidate-state">{DEFERRAL_SENTENCE[deferral.state]}</span>
      <span className="editor-muted">
        aimed at <code>{deferral.rhymeKey}</code>, deferred{" "}
        {deferral.record.timestamp.slice(0, 10)}
      </span>

      {deferral.state === "answered" && (
        <span className="editor-candidate-evidence">
          {deferral.readings.map((reading) => (
            <code key={reading.phonemes.join(" ")}>
              {say(reading.phonemes)} → {reading.key ?? "unstressed"}
            </code>
          ))}
        </span>
      )}

      {proposal !== null && acts.corrector !== undefined && (
        <CorrectionPanel
          word={deferral.word}
          rhymeKey={deferral.rhymeKey}
          current={[]}
          corrector={acts.corrector}
          standing={proposal}
        />
      )}

      {retry !== undefined && deferral.state === "unreached" && (
        <div className="editor-candidate-acts">
          <button type="button" className="editor-deferral-retry" onClick={() => retry(deferral)}>
            Queue {deferral.word} again
          </button>
        </div>
      )}
    </div>
  );
}

const DEFERRAL_SENTENCE: Record<ReadDeferral["state"], string> = {
  answered: "the engine reads this word now — nothing to do",
  unreached: "the agent could not be reached — nothing was proposed",
  proposed: "the agent's reading missed the Rhyme Key — judge it below",
};

/** The pull from R2 is a CLI step, and an unpulled queue looks empty, so the screen says how old it is. */
function Newest({ newest }: { newest: string | null }) {
  if (newest === null) {
    return (
      <span className="editor-queue-stale">
        Nothing on the queue at all — run <code>npm run appeals:pull</code> if that is a surprise.
      </span>
    );
  }
  return (
    <span className="editor-muted">
      Newest Candidate {newest.slice(0, 10)}; run <code>npm run appeals:pull</code> for anything
      since.
    </span>
  );
}

function QueueGroup({ group, acts }: { group: CandidateGroup; acts: CandidateActs }) {
  return (
    <article className="editor-queue-group">
      <h3>
        <code>{group.rhymeKey}</code>{" "}
        <span className="editor-muted">
          {group.outstanding === 0
            ? "nothing outstanding"
            : `${group.outstanding} outstanding of ${group.candidates.length}`}
        </span>
      </h3>

      <p className="editor-queue-day">
        {group.day === null ? (
          // An Appeal raised in Free Play carries a Seed the schedule never had.
          <span className="editor-queue-undated">No scheduled day holds this Rhyme Key.</span>
        ) : (
          <>
            {group.day.date} <span className="editor-muted">{group.day.weekday}</span> · Seed{" "}
            <strong>{group.day.seed}</strong>
          </>
        )}
        {" · "}
        Appealed against {group.seedWords.join(", ")}
      </p>

      <ul className="editor-queue-list">
        {group.candidates.map((candidate) => (
          <li key={`${candidate.word}-${candidate.candidate.timestamp}`}>
            <CandidateCardView candidate={candidate} acts={acts} />
          </li>
        ))}
      </ul>
    </article>
  );
}

export function DayCandidatesView({
  queue,
  rhymeKey,
  acts,
}: {
  queue: CandidateQueueReadout | null;
  rhymeKey: string;
  acts: CandidateActs;
}) {
  const day = candidatesForDay(queue, rhymeKey);
  if (day.all.length === 0) return null;

  return (
    <section className="editor-queue-day-panel">
      <h3>
        Candidates on this Rhyme Key{" "}
        <span className="editor-muted">
          {day.outstanding.length === 0
            ? "— all settled"
            : `— ${day.outstanding.length} outstanding of ${day.all.length}`}
        </span>
      </h3>

      {/* Selected by Rhyme Key, so a Candidate raised on another Puzzle can land here. */}
      {day.seedWords.length > 1 && (
        <p className="editor-queue-note">
          Raised against {day.seedWords.join(" and ")} — the same rhyme family, judged together.
        </p>
      )}

      <ul className="editor-queue-list">
        {day.all.map((candidate) => (
          <li key={`${candidate.word}-${candidate.candidate.timestamp}`}>
            <CandidateCardView candidate={candidate} acts={acts} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function CandidateCardView({
  candidate,
  acts,
}: {
  candidate: ReadCandidate;
  acts: CandidateActs;
}) {
  return (
    <div className={`editor-candidate editor-candidate-${cardFor(candidate)}`}>
      <span className="editor-candidate-word">{candidate.word}</span>
      <span className="editor-candidate-state">{STATE_SENTENCE[candidate.state]}</span>
      {candidate.state === "unconfirmed-rhyme" ? (
        <ListedLine listed={candidate.listed} />
      ) : (
        candidate.judged !== null && <JudgedLine judged={candidate.judged} />
      )}
      <CandidateEvidence candidate={candidate} />
      {candidate.state === "unconfirmed-rhyme" && (
        <ConfirmUnconfirmed listed={candidate.listed} acts={acts} appealed />
      )}
      {cardFor(candidate) === "correction" && acts.corrector !== undefined && (
        <CorrectionPanel
          word={candidate.word}
          rhymeKey={candidate.candidate.seedRhymeKey}
          current={evidenceFor(candidate).readings}
          corrector={acts.corrector}
          ask={`Ask an agent to correct ${candidate.word}`}
        />
      )}
      <CandidateActsView candidate={candidate} acts={acts} />
    </div>
  );
}

/**
 * The Decline takes a second click to show each ruling's consequence before it is taken, since two
 * of them withdraw wordhood on every day. All three are offered on every outstanding state: a name
 * the names data lacks reads `addable`.
 */
function CandidateActsView({
  candidate,
  acts,
}: {
  candidate: ReadCandidate;
  acts: CandidateActs;
}) {
  const add = acts.onAdd;
  const decline = acts.onDecline;
  const canAdd = add !== undefined && offersAdd(candidate);
  const canDecline = decline !== undefined && isOutstanding(candidate);
  if (!canAdd && !canDecline) return null;

  const busy = acts.writing === candidate.word;

  return (
    <div className="editor-candidate-acts">
      {canAdd && (
        <button
          type="button"
          className="editor-candidate-add"
          disabled={busy}
          onClick={() => add!(candidate)}
        >
          Queue {candidate.word} as an add
        </button>
      )}

      {canDecline && (
        <DeclineMenu
          word={candidate.word}
          rhymeKey={candidate.candidate.seedRhymeKey}
          busy={busy}
          suggested={suggestedDemotion(candidate)}
          onChoose={(choice) => decline!(candidate, choice)}
        />
      )}
    </div>
  );
}

function DeclineMenu({
  word,
  rhymeKey,
  busy,
  suggested = null,
  onChoose,
}: {
  word: string;
  rhymeKey: string;
  busy: boolean;
  suggested?: DeclineChoice | null;
  onChoose: (choice: DeclineChoice) => void;
}) {
  const [ruling, setRuling] = useState(false);

  if (!ruling) {
    return (
      <button
        type="button"
        className="editor-candidate-decline"
        disabled={busy}
        onClick={() => setRuling(true)}
      >
        {busy ? "Declining…" : "Decline…"}
      </button>
    );
  }

  return (
    <div className="editor-candidate-rulings" role="group" aria-label={`Decline ${word}`}>
      <p className="editor-candidate-rulings-lede">
        Declining <strong>{word}</strong> against <code>{rhymeKey}</code>:
      </p>
      {DECLINE_CHOICES.map((choice) => (
        <p key={choice} className={`editor-candidate-ruling editor-candidate-ruling-${declineWrites(choice)}`}>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setRuling(false);
              onChoose(choice);
            }}
          >
            {DECLINE_LABEL[choice]}
          </button>{" "}
          {choice === suggested && <strong className="editor-candidate-suggested">the Judge's suggestion. </strong>}
          <span className="editor-candidate-consequence">{DECLINE_CONSEQUENCE[choice]}</span>
        </p>
      ))}
      <button type="button" className="editor-candidate-ruling-cancel" onClick={() => setRuling(false)}>
        Leave it on the queue
      </button>
    </div>
  );
}

function JudgedLine({ judged }: { judged: JudgeRulingRecord }) {
  return (
    <p className="editor-candidate-judged">
      {judgeRulingSentence(judged)}
      {judged.why !== "" && (
        <>
          {" "}
          <q>{judged.why}</q>
        </>
      )}
    </p>
  );
}

export function DayUnconfirmedRhymesView({
  queue,
  rhymeKey,
  acts,
}: {
  queue: CandidateQueueReadout | null;
  rhymeKey: string;
  acts: CandidateActs;
}) {
  const listed = unconfirmedForDay(queue, rhymeKey);
  if (listed.length === 0) return null;

  return (
    <section className="editor-queue-day-panel editor-unconfirmed-panel">
      <h3>
        Unconfirmed Rhymes on this Rhyme Key{" "}
        <span className="editor-muted">: {listed.length}, accepted without Points</span>
      </h3>
      <p className="editor-queue-note">
        The Judge ruled each one a Rhyme here, and nobody has confirmed it. Left alone, it stays
        accepted. Confirming writes the reading, after which the word rhymes by itself. Declining
        takes it off the list, and the word gets the engine's own verdict on this key again.
      </p>
      <ul className="editor-queue-list">
        {listed.map((u) => (
          <li key={u.line.word}>
            <UnconfirmedRhymeCard listed={u} acts={acts} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function UnconfirmedRhymeCard({ listed, acts }: { listed: ReadUnconfirmedRhyme; acts: CandidateActs }) {
  const { line } = listed;
  const decline = acts.onDeclineUnconfirmed;
  return (
    <div className="editor-candidate editor-candidate-unconfirmed">
      <span className="editor-candidate-word">{line.word}</span>
      <span className="editor-candidate-state">{STATE_SENTENCE["unconfirmed-rhyme"]}</span>
      <ListedLine listed={listed} />
      <ConfirmUnconfirmed listed={listed} acts={acts} appealed={false} />
      {decline !== undefined && (
        <div className="editor-candidate-acts">
          <DeclineMenu
            word={line.word}
            rhymeKey={line.rhymeKey}
            busy={acts.writing === line.word}
            onChoose={(choice) => decline(line, choice)}
          />
        </div>
      )}
    </div>
  );
}

function ListedLine({ listed }: { listed: ReadUnconfirmedRhyme }) {
  const { line, judged } = listed;
  if (judged !== null) return <JudgedLine judged={judged} />;
  return (
    <p className="editor-candidate-judged">
      Listed by {line.writer}, on {KNEW_SENTENCE[line.ruling]}, at {line.confidence} confidence.
    </p>
  );
}

/**
 * A proposed reading stays a proposal, so joining or replacing stays the editor's choice
 * (ADR-0017).
 */
function ConfirmUnconfirmed({
  listed,
  acts,
  appealed,
}: {
  listed: ReadUnconfirmedRhyme;
  acts: CandidateActs;
  appealed: boolean;
}) {
  const { line } = listed;
  const gesture = confirmGesture(listed);

  if (gesture === "add") {
    const add = acts.onConfirmByAdd;
    if (add === undefined) return null;
    return (
      <div className="editor-candidate-acts">
        <button
          type="button"
          className="editor-candidate-add"
          disabled={acts.writing === line.word}
          onClick={() => add(listed, appealed)}
        >
          Confirm {line.word}: queue it as an add
        </button>
      </div>
    );
  }

  if (acts.corrector === undefined) return null;
  return (
    <CorrectionPanel
      word={line.word}
      rhymeKey={line.rhymeKey}
      current={listed.readings}
      corrector={acts.corrector}
      standing={gesture === "approve" ? confirmProposal(listed) : null}
      ask={gesture === "ask" ? `Ask an agent for a reading of ${line.word}` : undefined}
    />
  );
}

const STATE_SENTENCE: Record<ReadCandidate["state"], string> = {
  resolved: "rhymes now — nothing to do",
  declined: "declined for this Rhyme Key",
  "needs-tier": "rhymes, as a Bonus Word: rule its Tier",
  "is-a-name": "a name — demote it",
  "suggested-demotion": "the Judge says it is a name or not a word: a suggested Demotion",
  "unconfirmed-rhyme": "an Unconfirmed Rhyme: confirm it or Decline it",
  "needs-correction": "reads on another key — needs a correction",
  addable: "no reading the engine will take — an add",
};

function CandidateEvidence({ candidate }: { candidate: ReadCandidate }) {
  const { readings, relatives, composed } = evidenceFor(candidate);
  if (readings.length === 0 && relatives.length === 0 && composed === null) return null;

  // Only an `addable` word can have a reading with no wordhood, which only the supplement grants
  // (ADR-0009).
  const unknown = candidate.state === "addable";

  return (
    <span className="editor-candidate-evidence">
      {composed !== null && (
        <code>
          {composed.head.word} + {composed.tail.word} → {say(composed.phonemes)}
        </code>
      )}
      {relatives.map((relative) => (
        <code key={relative.word}>
          {relative.word} {relative.readings.map((r) => r.key ?? "—").join(", ")}
        </code>
      ))}
      {readings.map((reading) => (
        <code key={reading.phonemes.join(" ")}>
          {say(reading.phonemes)} → {reading.key ?? "unstressed"}
          {unknown ? " (no wordhood)" : ""}
        </code>
      ))}
    </span>
  );
}

function say(phonemes: Pronunciation): string {
  return phonemes.join(" ");
}
