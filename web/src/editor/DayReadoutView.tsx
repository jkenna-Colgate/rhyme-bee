/**
 * A day of the Editor's Pass on screen; `scripts/editorRead.ts` renders the
 * same readout to a terminal (ADR-0016). No figure is this page's own: each is
 * read off the readout or re-measured by `correctedDay`, and a day the editor
 * has moved has its band verdicts withdrawn rather than recomputed.
 */

import { useCallback, useState } from "react";
import type {
  DayReadout,
  ScheduledDayReadout,
  UnpinnableDayReadout,
  UnscheduledDateReadout,
} from "../../../scripts/editorDay.ts";
import { DEMOTION_REASONS, type Demotion, type DemotionReason } from "../../../src/demotions.ts";
import type { DriftReason } from "../../../src/schedule.ts";
import { VERDICTS, type TierVerdict } from "../../../src/tierOverride.ts";
import type { CandidateQueueReadout } from "../../../scripts/editorCandidates.ts";
import { AddQueueView } from "./AddQueueView.tsx";
import { DayCandidatesView, DayUnconfirmedRhymesView, type CandidateActs } from "./CandidateQueueView.tsx";
import { correctedDay } from "./correctedDay.ts";
import { DEMOTION_LABEL, DEMOTION_TITLE, showsDemotionReassurance } from "./demote.ts";
import type { RetieredWord } from "./retier.ts";
import type { EditorStatus } from "./status.ts";
import type { Adder } from "./useAdder.ts";
import type { Demoter } from "./useDemoter.ts";
import type { Disagreer } from "./useDisagreement.ts";
import type { TierPicker } from "./useTierPicker.ts";

export function DayReadoutView({
  readout,
  picker,
  demoter,
  adder,
  disagreer,
  status,
  candidates,
  candidateActs,
}: {
  readout: DayReadout;
  picker: TierPicker;
  demoter: Demoter;
  adder: Adder;
  /** Forwarded to `AddQueueView`, like `adder`. */
  disagreer: Disagreer;
  /** The add and the Decline the day's Candidate cards offer, built in `EditorApp` beside the hooks they reach. */
  candidateActs: CandidateActs;
  /** The whole queue, narrowed by the readout's own Rhyme Key, never the typed date, so no day shows another's Candidates. */
  candidates: CandidateQueueReadout | null;
  /** Forwarded to `AddQueueView`, whose Submit rule reads the index's state. */
  status: EditorStatus | null;
}) {
  switch (readout.outcome) {
    case "unpinnable":
      return <Disagreement readout={readout} />;
    case "not-scheduled":
      return <UnscheduledDate readout={readout} />;
    case "day":
      return (
        <ScheduledDay
          readout={readout}
          picker={picker}
          demoter={demoter}
          adder={adder}
          disagreer={disagreer}
          status={status}
          candidates={candidates}
          candidateActs={candidateActs}
        />
      );
  }
}

/**
 * The schedule/index disagreement takes the whole screen: in production it is
 * silent, the player getting Free Play instead, so meeting it here is the
 * point. It names both keys, since the repair is a choice between them.
 */
function Disagreement({ readout }: { readout: UnpinnableDayReadout }) {
  return (
    <section className="editor-alarm">
      <h2>Schedule / index disagreement</h2>
      <p className="editor-alarm-lede">
        The Seed Word <strong>{readout.seed}</strong> cannot be pinned to the Rhyme Key this day
        was scheduled with, so there is no Puzzle here to read.
      </p>
      <dl className="editor-pairs">
        <dt>Scheduled Rhyme Key</dt>
        <dd>
          <code>{readout.scheduledRhymeKey}</code>
        </dd>
        <dt>Rhyme Keys the index holds</dt>
        <dd>
          {readout.indexRhymeKeys.length === 0 ? (
            <em>none — the index has no reading of this spelling at all</em>
          ) : (
            readout.indexRhymeKeys.map((key) => (
              <code key={key} className="editor-key">
                {key}
              </code>
            ))
          )}
        </dd>
      </dl>
      <p className="editor-detail">{readout.detail}</p>
      <p>
        A player asking for {readout.date} would be handed Free Play instead, silently. Correct the
        day in <code>data/schedule.json</code>, or rebuild the index with{" "}
        <code>npm run build:index</code>.
      </p>
    </section>
  );
}

/**
 * A date the Schedule does not cover. It names where the Schedule begins rather
 * than showing nothing, so a typo reads as a typo instead of as an empty screen.
 */
function UnscheduledDate({ readout }: { readout: UnscheduledDateReadout }) {
  return (
    <section className="editor-empty">
      <h2>No Daily Puzzle on {readout.date}</h2>
      <p>
        The Schedule begins on <strong>{readout.firstDate}</strong>.
      </p>
    </section>
  );
}

/** The one write the day's word lists have in flight, whichever act it is; a second is refused until it settles. */
export function useWordWrite(): {
  writing: string | null;
  write: (word: string, act: () => Promise<void>) => void;
} {
  const [writing, setWriting] = useState<string | null>(null);
  const write = useCallback(
    (word: string, act: () => Promise<void>) => {
      if (writing !== null) return;
      setWriting(word);
      void act().finally(() => setWriting(null));
    },
    [writing],
  );
  return { writing, write };
}

function ScheduledDay({
  readout,
  picker,
  demoter,
  adder,
  disagreer,
  status,
  candidates,
  candidateActs,
}: {
  readout: ScheduledDayReadout;
  picker: TierPicker;
  demoter: Demoter;
  adder: Adder;
  /** Forwarded to `AddQueueView`. */
  disagreer: Disagreer;
  /** Forwarded to `AddQueueView`. */
  status: EditorStatus | null;
  /** The whole queue, narrowed to this day's Rhyme Key by `DayCandidatesView`. */
  candidates: CandidateQueueReadout | null;
  /** The acts the panel's cards offer, forwarded. */
  candidateActs: CandidateActs;
}) {
  const { drift } = readout;
  // Which word's menu is showing. One at a time: the menu is a choice about one
  // word, and two open at once would invite a click meant for the other.
  const [picking, setPicking] = useState<string | null>(null);

  // Every standing correction applied. `moved` withdraws the band verdicts and
  // stands the drift report down.
  const { answers, bonusWords, facts, moved } = correctedDay(readout, picker.state, demoter.state);

  const { writing, write } = useWordWrite();

  const judge = (word: string, verdict: TierVerdict, locked?: boolean) => {
    setPicking(null);
    write(word, () => picker.judge(word, verdict, locked));
  };

  const demote = (word: string, reason: DemotionReason) => {
    setPicking(null);
    write(word, () => demoter.demote(word, reason));
  };

  return (
    <>
      <header className="editor-day-head">
        <h2>
          {readout.date} <span className="editor-muted">{readout.weekday} · week {readout.week}</span>
        </h2>
      </header>

      {/* The Seed Word's pronunciation first: it decides every judgement below. */}
      <section className="editor-seed">
        <div className="editor-seed-word">{readout.seed}</div>
        <div className="editor-seed-said">spoken “{readout.seedRespelling}”</div>
        <div className="editor-seed-key">
          Rhyme Key <code>{readout.rhymeKey}</code>
        </div>
      </section>

      {/* Count and Difficulty against their own bands, since a long day and a
          hard one differ. Bands are advisory after review (ADR-0012). */}
      <section className="editor-figures">
        <Figure
          label="Answers"
          value={String(facts.answerCount)}
          band={
            drift.sizeBand === undefined
              ? null
              : `band ${drift.sizeBand.min}–${drift.sizeBand.max}`
          }
          inBand={
            drift.sizeBand === undefined || moved
              ? null
              : !drift.reasons.includes("answer-count-out-of-band")
          }
        />
        <Figure label="Max Score" value={String(facts.maxScore)} band={null} inBand={null} />
        <Figure
          label="Difficulty"
          value={facts.difficulty.toFixed(4)}
          band={
            drift.weekdayBand === null
              ? null
              : `${drift.weekdayBand.weekday} band ${drift.weekdayBand.min.toFixed(4)}–${drift.weekdayBand.max.toFixed(4)}`
          }
          inBand={
            drift.weekdayBand === null || moved
              ? null
              : !drift.reasons.includes("difficulty-out-of-band")
          }
        />
      </section>

      <p className="editor-recorded">
        The schedule recorded {drift.recorded.answerCount} Answers · Difficulty{" "}
        {drift.recorded.difficulty.toFixed(4)}
      </p>

      {moved && (
        <p className="editor-moved">
          Your corrections have moved this day. The built index still reads{" "}
          {readout.facts.answerCount} Answers · Max Score {readout.facts.maxScore} · Difficulty{" "}
          {readout.facts.difficulty.toFixed(4)}, so the band verdicts are withheld until{" "}
          <code>npm run build:index</code> folds them in.
        </p>
      )}

      {!moved && <Drift reasons={drift.reasons} />}

      {picker.error !== null && (
        <p className="editor-write-failed">{picker.error} The day is unchanged.</p>
      )}

      {picker.recorded !== null && <Recorded recorded={picker.recorded} />}

      {/* Above the lists: a day can hold hundreds of words, and the queue is
          wanted the moment a gap is spotted. */}
      <AddQueueView
        date={readout.date}
        rhymeKey={readout.rhymeKey}
        adder={adder}
        disagreer={disagreer}
        corrector={candidateActs.corrector}
        status={status}
      />

      {/* The words players said were missing, beside the ones the editor noticed. */}
      <DayCandidatesView queue={candidates} rhymeKey={readout.rhymeKey} acts={candidateActs} />
      <DayUnconfirmedRhymesView queue={candidates} rhymeKey={readout.rhymeKey} acts={candidateActs} />

      <p className="editor-lists-note">
        Click a word to set its <strong>Tier</strong>. The verdict is written to{" "}
        <code>data/tier-overrides.csv</code> on click, with the prevalence measured at that moment
        beside it, and governs the word itself plus any inflected form that has no prevalence row
        of its own. The same menu removes a word that is a name or is not a word at all: that is
        written to <code>data/demotions.txt</code>, takes the word out of every Puzzle, and is
        reversed only by hand.
      </p>

      <div className="editor-lists">
        <WordList
          title="Answers"
          words={answers}
          picking={picking}
          onPick={setPicking}
          onJudge={judge}
          onDemote={demote}
          writing={writing}
        />
        <WordList
          title="Bonus Words"
          words={bonusWords}
          picking={picking}
          onPick={setPicking}
          onJudge={judge}
          onDemote={demote}
          writing={writing}
        />
      </div>
    </>
  );
}

function Figure({
  label,
  value,
  band,
  inBand,
}: {
  label: string;
  value: string;
  band: string | null;
  /** `null` where no band verdict applies: Max Score has none, and a moved day's is withdrawn. */
  inBand: boolean | null;
}) {
  return (
    <div className="editor-figure">
      <div className="editor-figure-label">{label}</div>
      <div className="editor-figure-value">{value}</div>
      {band !== null && (
        <div className={`editor-figure-band${inBand === false ? " editor-out-of-band" : ""}`}>
          {band}
          {inBand !== null && ` · ${inBand ? "inside" : "outside"}`}
        </div>
      )}
    </div>
  );
}

const DRIFT_MESSAGE: Record<DriftReason, string> = {
  "answer-count-out-of-band": "Answer count is outside the size band this day was dealt from",
  "difficulty-out-of-band": "Difficulty is outside its weekday’s band",
};

/** Drift, as a warning and never a gate (ADR-0012). */
function Drift({ reasons }: { reasons: readonly DriftReason[] }) {
  if (reasons.length === 0) return null;
  return (
    <section className="editor-warning">
      <ul>
        {reasons.map((reason) => (
          <li key={reason}>{DRIFT_MESSAGE[reason]}.</li>
        ))}
      </ul>
      <p>Band membership is advisory after review — this is for your eye.</p>
    </section>
  );
}

const VERDICT_LABEL: Record<TierVerdict, string> = {
  bonus: "Bonus Word",
  "answer-rare": "Answer, rare",
  "answer-common": "Answer, common",
  none: "None — prevalence governs",
};

/**
 * The last judgement written, and what else it reached. An override on a lemma
 * also re-tiers derived forms with no prevalence row of their own, which is
 * accepted and shown here. The reach is over the whole index, because a lemma
 * and its inflections rarely share a Rhyme Key, so they move on other days.
 */
function Recorded({ recorded }: { recorded: NonNullable<TierPicker["recorded"]> }) {
  const { appended, reach } = recorded;
  return (
    <section className="editor-written">
      <p>
        Recorded <strong>{appended.word}</strong> as{" "}
        <strong>{VERDICT_LABEL[appended.verdict]}</strong>.{" "}
        {appended.measured === null
          ? "The prevalence data had no row for it, which the file records as an empty measurement."
          : `Prevalence read ${appended.measured} at that moment.`}
      </p>
      {reach.length > 0 && (
        <p className="editor-reach">
          This also governs{" "}
          {reach.length === 1
            ? "one derived form with no prevalence row of its own"
            : `${reach.length} derived forms with no prevalence row of their own`}
          , mostly on other days: <span className="editor-reach-words">{reach.join(", ")}</span>
        </p>
      )}
    </section>
  );
}

/**
 * One Tier's words, never interleaved with the other's, since the split is
 * what the editor checks. Alphabetical in columns, to run against a
 * third-party list by eye.
 */
function WordList({
  title,
  words,
  picking,
  onPick,
  onJudge,
  onDemote,
  writing,
}: {
  title: string;
  words: RetieredWord[];
  picking: string | null;
  onPick: (word: string | null) => void;
  onJudge: (word: string, verdict: TierVerdict, locked?: boolean) => void;
  onDemote: (word: string, reason: DemotionReason) => void;
  writing: string | null;
}) {
  const sorted = [...words].sort((a, b) => a.word.localeCompare(b.word));
  return (
    <section className="editor-list">
      <h3>
        {title} <span className="editor-muted">({sorted.length})</span>
      </h3>
      {sorted.length === 0 ? (
        <p className="editor-muted">(none)</p>
      ) : (
        <ul className="editor-words">
          {sorted.map((entry) => (
            <li key={entry.word} className="editor-word-row">
              <button
                type="button"
                className="editor-word"
                aria-expanded={picking === entry.word}
                disabled={writing !== null}
                onClick={() => onPick(picking === entry.word ? null : entry.word)}
              >
                <span className="editor-word-text">{entry.word}</span>
                <Marks entry={entry} />
                {writing === entry.word && <span className="editor-mark">writing…</span>}
              </button>
              {picking === entry.word && (
                <VerdictMenu entry={entry} onJudge={onJudge} onDemote={onDemote} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * What is already true of a word: its standing verdict, how many rows it
 * carries, so a reversal is never invisible (ADR-0015), and the word its
 * knownness is inherited from.
 */
function Marks({ entry }: { entry: RetieredWord }) {
  return (
    <>
      {entry.verdict !== null && (
        <span className={`editor-mark editor-verdict-${entry.verdict}`}>
          {VERDICT_LABEL[entry.verdict]}
        </span>
      )}
      {entry.locked && (
        <span className="editor-mark editor-locked" title="Locked over the Tier moves from Session Records">
          locked
        </span>
      )}
      {entry.moved && (
        <span
          className="editor-mark editor-moved"
          title="Moved to Answer by Session Records (data/tier-moves.csv)"
        >
          moved by play
        </span>
      )}
      {entry.rows > 1 && (
        <span
          className="editor-mark editor-reversed"
          title={`${entry.rows} rows in data/tier-overrides.csv — this word has been judged more than once`}
        >
          reversed ×{entry.rows}
        </span>
      )}
      {entry.source !== null && entry.source !== entry.word && (
        <span
          className="editor-mark editor-inherited"
          title={`No prevalence row of its own — its knownness comes from ${entry.source}`}
        >
          via {entry.source}
          {entry.sourceVerdict !== null && entry.sourceVerdict !== "none"
            ? ` (${VERDICT_LABEL[entry.sourceVerdict]})`
            : ""}
        </span>
      )}
    </>
  );
}

/**
 * The four verdicts, in `VERDICTS` order. `none` is a peer, never an "undo":
 * withdrawing and reversing are different acts (ADR-0015). There is no
 * confirmation step: the file is append-only, and a reversal is another click.
 */
function VerdictMenu({
  entry,
  onJudge,
  onDemote,
}: {
  entry: RetieredWord;
  onJudge: (word: string, verdict: TierVerdict, locked?: boolean) => void;
  onDemote: (word: string, reason: DemotionReason) => void;
}) {
  return (
    <div className="editor-menu">
      <div className="editor-verdicts" role="group" aria-label={`Tier for ${entry.word}`}>
        {VERDICTS.map((verdict) => (
          <button
            type="button"
            key={verdict}
            className={`editor-verdict${
              entry.verdict === verdict ? " editor-verdict-standing" : ""
            }`}
            onClick={() => onJudge(entry.word, verdict)}
          >
            {VERDICT_LABEL[verdict]}
          </button>
        ))}
        {entry.verdict !== null && (
          <LockToggle word={entry.word} verdict={entry.verdict} locked={entry.locked} onJudge={onJudge} />
        )}
      </div>
      <DemoteMenu entry={entry} onDemote={onDemote} />
    </div>
  );
}

/**
 * The lock on the verdict standing on this word, offered only where one
 * stands. Toggling writes that verdict again, with or without the lock; a menu
 * pick keeps it. Session Records cannot move a locked Bonus Word (ADR-0015).
 */
function LockToggle({
  word,
  verdict,
  locked,
  onJudge,
}: {
  word: string;
  verdict: TierVerdict;
  locked: boolean;
  onJudge: (word: string, verdict: TierVerdict, locked?: boolean) => void;
}) {
  return (
    <button
      type="button"
      className={`editor-verdict editor-lock${locked ? " editor-verdict-standing" : ""}`}
      title={
        locked
          ? "Locked: Session Records cannot move this word. Click to unlock."
          : "Lock this verdict, so Session Records cannot move the word to Answer."
      }
      onClick={() => onJudge(word, verdict, !locked)}
    >
      {locked ? "Unlock" : "Lock"}
    </button>
  );
}

/**
 * The demote gesture's second click: the word opened this menu and the reason
 * is chosen here, so no misclick takes a word's wordhood and none takes it
 * without saying why. The reason is never defaulted, since it is the rejection
 * the player receives. Undoing a demotion is a hand edit of `data/demotions.txt`.
 */
function DemoteMenu({
  entry,
  onDemote,
}: {
  entry: RetieredWord;
  onDemote: (word: string, reason: DemotionReason) => void;
}) {
  return (
    <div className="editor-demote" role="group" aria-label={`Remove ${entry.word}`}>
      <span className="editor-demote-lede">Not a word to serve:</span>
      {DEMOTION_REASONS.map((reason) => (
        <button
          type="button"
          key={reason}
          className="editor-demote-reason"
          title={DEMOTION_TITLE[reason]}
          onClick={() => onDemote(entry.word, reason)}
        >
          {DEMOTION_LABEL[reason]}
        </button>
      ))}
    </div>
  );
}

/**
 * What a demotion said, drawn above the tabs: it is raised from the day or the
 * Candidate Queue, and withdraws wordhood from every Puzzle.
 */
export function DemoteBanner({ demoter }: { demoter: Demoter }) {
  return (
    <>
      {/* A refused demotion is loud, since the word is still served. A 409
          already says the word has no wordhood, so it gets no "still a word". */}
      {demoter.error !== null && (
        <p className="editor-write-failed">
          {demoter.error}
          {showsDemotionReassurance(demoter.alreadyDemoted) && (
            <>
              {" "}
              <strong>Nothing was demoted</strong> — the word is still a word.
            </>
          )}
        </p>
      )}

      {demoter.recorded !== null && <Demoted demotion={demoter.recorded} />}
    </>
  );
}

/**
 * The last demotion written. It says the word is gone from every Puzzle, the
 * fact most easily missed, and names the hand edit that undoes it.
 */
function Demoted({ demotion }: { demotion: Demotion }) {
  return (
    <section className="editor-written">
      <p>
        Removed <strong>{demotion.word}</strong>. {DEMOTION_TITLE[demotion.reason]}. It is out of
        every Puzzle, not just this one.
      </p>
      <p className="editor-reach">
        Written to <code>data/demotions.txt</code>. There is no undo here: delete the line to put
        the word back.
      </p>
    </section>
  );
}
