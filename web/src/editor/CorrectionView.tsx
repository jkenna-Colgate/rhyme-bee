/**
 * The approve card: an agent's proposed reading beside the engine's current
 * one, with the choice of replacing or joining. Drawn on a `needs-correction`
 * Candidate and on a deferred add whose proposal failed verification, which is
 * one proposal awaiting one approval. It decides nothing: the rules and
 * sentences are `correction.ts`'s, where tests hold them.
 */

import { useState } from "react";
import type { RhymeKey } from "../../../src/phonology.ts";
import type { ReadingEvidence } from "../../../src/supplementEvidence.ts";
import type { CorrectionProposal, CorrectionWriteResult } from "../../../scripts/editor/correctionOutcome.ts";
import {
  CORRECTION_MODE_CONSEQUENCE,
  CORRECTION_MODE_LABEL,
  CORRECTION_REACH,
  correctionModes,
  movedDays,
} from "./correction.ts";
import { SeedWordChecks } from "./SeedWordChecks.tsx";
import type { Corrector } from "./useCorrector.ts";

/** The whole gesture for one word. `current` is passed in so the "before" side shows before any agent is asked. */
export function CorrectionPanel({
  word,
  rhymeKey,
  current,
  corrector,
  ask,
  standing = null,
}: {
  word: string;
  /** The Rhyme Key this correction is judged against. */
  rhymeKey: RhymeKey;
  current: ReadingEvidence[];
  corrector: Corrector;
  /** The button's words. Absent when a proposal is already in hand: an agent that has answered is not asked again. */
  ask?: string;
  /** A proposal the add path already made, which this card offers instead of asking. */
  standing?: CorrectionProposal | null;
}) {
  const [putDown, setPutDown] = useState(false);
  const busy = corrector.busy === word;
  // One word can sit on two Rhyme Keys' cards, and a proposal answers only its own.
  const mine =
    corrector.proposal !== null &&
    corrector.proposal.word === word &&
    corrector.proposal.target === rhymeKey
      ? corrector.proposal
      : null;
  const landed =
    corrector.result !== null && corrector.result.word === word ? corrector.result : null;
  // A fresh ask supersedes a handed proposal.
  const shown = mine ?? (putDown ? null : standing);

  return (
    <div className="editor-correction">
      {ask !== undefined && shown === null && landed === null && (
        <button
          type="button"
          className="editor-correction-ask"
          disabled={busy}
          onClick={() => void corrector.propose(word, rhymeKey)}
        >
          {busy ? "Asking the agent…" : ask}
        </button>
      )}

      {shown !== null && shown.outcome === "agent-unavailable" && (
        <p className="editor-correction-missed">
          The agent did not answer, and nothing was written. Ask again — a tooling failure costs a
          word, not the evening.
        </p>
      )}

      {shown !== null && shown.outcome === "nothing-to-correct" && (
        <p className="editor-correction-missed">
          {shown.rhymesDirectly
            ? "There is nothing to correct: the engine already reads this word on this Rhyme Key."
            : "There is nothing to correct: the engine holds no reading for this word at all, which is an add rather than a correction."}
        </p>
      )}

      {shown !== null && shown.outcome === "proposed" && (
        <Proposal
          proposal={shown}
          current={current}
          corrector={corrector}
          busy={busy}
          putDown={() => {
            setPutDown(true);
            corrector.dismiss();
          }}
        />
      )}

      {landed !== null && <Landed result={landed} />}

      {corrector.error !== null && busy === false && shown === null && landed === null && (
        <p className="editor-write-failed">{corrector.error}</p>
      )}
    </div>
  );
}

/**
 * The proposal beside the engine's reading, aligned in one table since the
 * difference is what is judged, each with its Rhyme Key and the proposal with
 * its respelling.
 */
function Proposal({
  proposal,
  current,
  corrector,
  busy,
  putDown,
}: {
  proposal: CorrectionProposal;
  current: ReadingEvidence[];
  corrector: Corrector;
  busy: boolean;
  /** Walk away. Nothing was written, which is what makes asking free. */
  putDown: () => void;
}) {
  const modes = correctionModes(current);
  return (
    <div className="editor-correction-proposal">
      <dl className="editor-correction-beside">
        <dt>The engine reads</dt>
        <dd>
          {current.length === 0 ? (
            <span className="editor-muted">nothing — the pinned sources have no reading.</span>
          ) : (
            current.map((reading) => (
              <code key={reading.phonemes.join(" ")}>
                {reading.phonemes.join(" ")} → {reading.key ?? "unstressed"}
              </code>
            ))
          )}
        </dd>
        <dt>The agent proposes</dt>
        <dd>
          <code>
            {proposal.phonemes.join(" ")} → {proposal.key ?? "unstressed"}
          </code>{" "}
          <span className="editor-correction-respelling">{proposal.respelling}</span>
        </dd>
      </dl>

      <p className={proposal.reaches ? "editor-correction-reaches" : "editor-correction-misses"}>
        {proposal.reaches ? (
          <>
            This reaches <code>{proposal.target}</code> — the Candidate's own Rhyme Key. Approving
            it makes the word rhyme.
          </>
        ) : (
          <>
            This does <strong>not</strong> reach <code>{proposal.target}</code>. If it is the
            word's honest reading, approving it is the Decline: the player is then told the word
            does not rhyme rather than that it is not a word we know.
          </>
        )}
      </p>

      <p className="editor-correction-reach">{CORRECTION_REACH}</p>

      {modes.map((mode) => (
        <p key={mode} className={`editor-correction-mode editor-correction-mode-${mode}`}>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void corrector.approve(proposal.word, proposal.target, proposal.phonemes, mode)
            }
          >
            {CORRECTION_MODE_LABEL[mode]}
          </button>{" "}
          <span className="editor-correction-consequence">
            {CORRECTION_MODE_CONSEQUENCE[mode]}
          </span>
        </p>
      ))}

      <button
        type="button"
        className="editor-correction-cancel"
        disabled={busy}
        onClick={putDown}
      >
        Leave the reading as it is
      </button>
    </div>
  );
}

/** What an approved correction came to. A day that did not move is named once, so silence means one thing. */
function Landed({ result }: { result: CorrectionWriteResult }) {
  const moved = movedDays(result);
  return (
    <div className="editor-correction-landed">
      <p>
        Wrote {result.written.length === 1 ? "one reading" : `${result.written.length} readings`} to{" "}
        <code>data/supplement.csv</code>
        {result.mode === "join" ? ", as alternates in the word's one row" : ""}:{" "}
        {result.written.map((phonemes) => (
          <code key={phonemes.join(" ")}>{phonemes.join(" ")}</code>
        ))}
      </p>
      <p className="editor-muted">
        Rhyme {result.keysBefore.length === 1 ? "Key" : "Keys"}{" "}
        {result.keysBefore.join(", ") || "none"} → {result.keysAfter.join(", ") || "none"}.
        Rechecked {result.rechecked.length} {result.rechecked.length === 1 ? "key" : "keys"} over{" "}
        {result.days.length} scheduled {result.days.length === 1 ? "day" : "days"}.
      </p>

      {!result.rebuilt.ok && (
        <p className="editor-write-failed">
          The reading is written, but the Rhyme Index did not rebuild, so the figures below are
          the artifact as it was: {result.rebuilt.error}
        </p>
      )}

      {result.days.length === 0 && (
        <p className="editor-muted">
          No scheduled day sits on either Rhyme Key, so no Daily Puzzle moved.
        </p>
      )}

      {result.days.length > 0 && moved.length === 0 && (
        <p className="editor-muted">
          {result.days.map((day) => day.date).join(", ")} rechecked — nothing moved.
        </p>
      )}

      {moved.map((day) => (
        <p key={day.date} className="editor-correction-moved">
          <strong>{day.date}</strong> ({day.seed}, <code>{day.rhymeKey}</code>):{" "}
          {day.heldBefore !== day.heldAfter && (
            <>
              {result.word} {day.heldAfter ? "is now in the Puzzle" : "has left the Puzzle"}.{" "}
            </>
          )}
          {day.before !== null && day.after !== null && (
            <>
              {day.before.answerCount} → {day.after.answerCount} Answers, max Score{" "}
              {day.before.maxScore} → {day.after.maxScore}, Difficulty{" "}
              {day.before.difficulty.toFixed(2)} → {day.after.difficulty.toFixed(2)}.
            </>
          )}
        </p>
      ))}

      <SeedWordChecks checks={result.seedWords} />
    </div>
  );
}
