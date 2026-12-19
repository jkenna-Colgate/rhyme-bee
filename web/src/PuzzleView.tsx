/**
 * The Puzzle view, a rendering of the tested session core; it holds no game
 * logic. Score, Rank, the Reveal's missed lists and the outcome are all read off
 * the `Session`. A Puzzle waits for the start tap because iOS Safari speaks only
 * inside a user gesture, and the spoken Seed Word is the mechanic.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { playableSeeds } from "../../src/curation.ts";
import type { PuzzleEntry, RhymeIndex, SeedWord } from "../../src/rhymeIndex.ts";
import { localCalendarDate } from "../../src/schedule.ts";
import type { LadderRank } from "../../src/scoring.ts";
import type { Session, SubmissionResult } from "../../src/session.ts";
import {
  appealedVerdict,
  isAccepted,
  isTiered,
  REJECTION_MESSAGE,
  type AppealedVerdict,
} from "../../src/verdict.ts";
import { dailyPuzzle, freePlayPuzzle, openingPuzzle, SCHEDULE, type PuzzleKind } from "./bootPuzzle.ts";
import { GAME_NAME, PREMISE } from "./brand.ts";
import { dateline } from "./dateline.ts";
import { APPEAL_PATH } from "./endpoints.ts";
import { isFirstVisit, markVisited } from "./firstVisit.ts";
import { perches, takeOff, useArrival, type Departure } from "./flight/arrival.ts";
import { PerchedBee, SeedWordText } from "./flight/SeedWordText.tsx";
import { Masthead } from "./Masthead.tsx";
import { shareRank, type ShareContext, type ShareOutcome } from "./share/shareGesture.ts";
import { speak, speechSupported } from "./speech.ts";
import { usePuzzleSession } from "./usePuzzleSession.ts";
import { FeedbackButton } from "./feedback/FeedbackButton.tsx";
import { FoundWords } from "./FoundWords.tsx";

export function PuzzleView({ index }: { index: RhymeIndex }) {
  // The shared in-band Seed pool, for both the opening fallback and Free Play.
  const pool = useMemo(() => playableSeeds(index), [index]);

  // Read once at mount: `markVisited` fires on the start tap, and the Tutorial
  // being played must not change underneath the player. Still kept while the
  // Tutorial is off, so the flag is truthful when it returns.
  const [firstVisit] = useState(isFirstVisit);

  // The player's own local calendar date (ADR-0013), resolved once and reused
  // by both the boot decision and the "Today's Puzzle" control below.
  const date = useMemo(() => localCalendarDate(), []);

  // Resolved even outside the Daily Puzzle, for the way back to it. Null means
  // the schedule has nothing for this date.
  const daily = useMemo(() => dailyPuzzle(index, SCHEDULE, date), [index, date]);

  const opening = useMemo(
    () => openingPuzzle(index, pool, daily, firstVisit),
    [index, pool, daily, firstVisit],
  );

  const { session, last, seq, puzzleSeq, kind, submit, reveal, newPuzzle } = usePuzzleSession(
    index,
    opening,
  );

  const [field, setField] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  // The start tap speaks the first Seed Word synchronously, inside the gesture,
  // which unlocks synthesis for the visit on iOS; the effect must not repeat it.
  const [departure, setDeparture] = useState<Departure | null>(null);
  const started = departure !== null;
  const spoken = useRef<string | null>(null);
  const seedWord = session.puzzle.seed.word;
  const gateRef = useRef<HTMLElement>(null);
  const puzzleRef = useRef<HTMLDivElement>(null);
  useArrival(departure, puzzleRef);

  function start() {
    speak(seedWord);
    spoken.current = seedWord;
    // Spent on the tap, not on mount: a player who never taps has not had their Tutorial.
    if (firstVisit) markVisited();
    setDeparture(takeOff(gateRef.current));
  }

  useEffect(() => {
    if (!started) return;
    if (spoken.current === seedWord) return;
    spoken.current = seedWord;
    speak(seedWord);
  }, [started, seedWord]);

  // A rising edge on "every Answer found", so the overlay shows once per Session
  // and not again for the Bonus Words submitted afterwards.
  const isComplete = session.outcome() === "complete";
  const wasComplete = useRef(false);
  const [showComplete, setShowComplete] = useState(false);
  useEffect(() => {
    if (isComplete && !wasComplete.current) setShowComplete(true);
    wasComplete.current = isComplete;
  }, [isComplete]);

  function dismissComplete() {
    setShowComplete(false);
    inputRef.current?.focus();
  }

  // A give-up gate: the button only arms a confirmation, and `reveal()` ends the Session.
  const missed = useMemo(
    () => ({ answers: session.missedAnswers(), bonus: session.missedBonusWords() }),
    [session],
  );
  const [confirming, setConfirming] = useState(false);

  function takeReveal() {
    reveal();
    setConfirming(false);
  }

  function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    submit(field);
    setField("");
    inputRef.current?.focus();
  }

  // A fresh draw from the pool, unsaved; the daily Session comes back on the next load.
  function onNewPuzzle() {
    if (pool.length === 0) return;
    newPuzzle(freePlayPuzzle(index, pool));
    setField("");
    setConfirming(false);
    inputRef.current?.focus();
  }

  // A control the player takes, not an advance at a Puzzle's end: a stuck
  // player should not have to finish to leave. `open` resumes today's Session.
  function onDailyPuzzle() {
    if (daily === null) return;
    newPuzzle(daily);
    setField("");
    setConfirming(false);
    inputRef.current?.focus();
  }

  // The Puzzle does not begin until the player taps. This is the audio unlock,
  // not decoration: without a gesture the Seed Word is never spoken on a phone,
  // and a game adjudicated against a pronunciation the player never heard is a
  // game whose premise is discovered through rejection.
  if (!started) return <StartGate kind={kind} date={date} onStart={start} panelRef={gateRef} />;

  // Where a Session goes next. At the foot of the page while one is in play, and
  // with the notice that says it is over once it has ended, since by then the
  // lists of missed words stand between the player and the foot of the page.
  const freePlay = (className: string) => (
    <button type="button" className={className} onClick={onNewPuzzle}>
      Free play
    </button>
  );

  return (
    <>
      <Masthead>
        {kind === "daily" ? (
          <p className="masthead__date">{dateline(date)}</p>
        ) : (
          <p>{EDITION[kind]}</p>
        )}
        {/* Only when there is somewhere to go: on the Daily Puzzle the player is
            already there, and a date outside the run has no Puzzle to offer. */}
        {kind !== "daily" && daily !== null && (
          <button type="button" className="link" onClick={onDailyPuzzle}>
            Today’s Puzzle
          </button>
        )}
        {/* Up here because a phone shows the foot of the page only past the whole ladder. */}
        <FeedbackButton session={session} />
      </Masthead>

      {/* In this order for a phone, which shows one thing under another: the
          word, the box, the Rank, the words found, then the ladder. A computer
          moves the ladder to a column on the right (`styles.css`). */}
      <div className="puzzle" ref={puzzleRef}>
        <section className="panel panel--play" aria-label="Seed Word">
          <Seed session={session} perched={perches(departure)} />

          {/* An ended Session has no entry: the shell reflects "over" structurally,
              rather than rendering a refusal for every word typed after the fact. */}
          {session.ended ? (
            <EndedNotice
              gaveUp={session.outcome() === "given-up"}
              score={session.score()}
              rank={<HeldRank session={session} />}
            >
              {freePlay("button")}
            </EndedNotice>
          ) : (
            <>
              <form className="entry" onSubmit={onSubmit}>
                <input
                  ref={inputRef}
                  className="entry__input"
                  type="text"
                  value={field}
                  onChange={(event) => setField(event.target.value)}
                  placeholder="Type a rhyme"
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-label="Your rhyme"
                />
                <button className="entry__submit" type="submit">
                  Enter
                </button>
              </form>

              {/* Both flashes are re-keyed on `seq` to remount and restart the
                  banner's timer, with distinct prefixes: a shared key made React
                  drop the banner's fiber and leave an orphan node on screen forever. */}
              <div className="result">
                {last && <Feedback key={`feedback-${seq}`} result={last} seed={session.seed} />}
                {last?.rankChange && (
                  <RankBanner
                    key={`rank-${seq}`}
                    label={last.rankChange.to.label}
                    top={last.rankChange.to.index === topRankIndex(session)}
                  />
                )}
              </div>
            </>
          )}

          <RankLine session={session} kind={kind} />
        </section>

        <div className="puzzle__words">
          {/* Keyed per Puzzle, so the word order is never carried into the next one. */}
          <FoundSessionWords key={puzzleSeq} session={session} />
          {session.ended && <MissedWords answers={missed.answers} bonus={missed.bonus} />}
        </div>

        <RankLadder session={session} kind={kind} />
      </div>

      {/* Neither has anything to offer once the Session has ended: there is
          nothing left to reveal, and the notice carries the way on. */}
      {!session.ended && (
        <footer className="puzzle__foot">
          {/* With nothing left to disclose there is no Reveal to offer, and with
              every Answer found there is nothing to give up, so no confirmation. */}
          {(missed.answers.length > 0 || missed.bonus.length > 0) && (
            <button
              type="button"
              className="link"
              onClick={() => (isComplete ? takeReveal() : setConfirming(true))}
            >
              {isComplete ? "★ Show the Bonus Words I missed" : "Reveal Answers"}
            </button>
          )}
          {freePlay("link")}
        </footer>
      )}

      {showComplete && (
        <CompletionOverlay
          score={session.score()}
          rank={<HeldRank session={session} />}
          onDismiss={dismissComplete}
        />
      )}

      {confirming && (
        <GiveUpConfirm
          remaining={missed.answers.length}
          onConfirm={takeReveal}
          onCancel={() => {
            setConfirming(false);
            inputRef.current?.focus();
          }}
        />
      )}
    </>
  );
}

/**
 * A Free Play draw is nobody else's and is not kept, so the player should be
 * able to tell it from the Daily Puzzle, which is called by its date.
 */
const EDITION: Record<Exclude<PuzzleKind, "daily">, string> = {
  tutorial: "Warm-up",
  free: "Free play",
};

// --- The start tap ------------------------------------------------------------

/** One caption per kind, told rather than inferred from whether a Daily Puzzle resolved. */
const START_TITLE: Record<PuzzleKind, string> = {
  daily: "Today’s puzzle",
  tutorial: `Welcome to ${GAME_NAME}`,
  free: "Free play",
};

/** The opening beat, and the gesture browsers demand before they will speak. */
function StartGate({
  kind,
  date,
  onStart,
  panelRef,
}: {
  kind: PuzzleKind;
  date: string;
  onStart: () => void;
  panelRef: React.RefObject<HTMLElement>;
}) {
  return (
    <>
      <Masthead>
        <p>{dateline(date)}</p>
      </Masthead>
      <section className="panel" ref={panelRef}>
        <h2 className="panel__title">{START_TITLE[kind]}</h2>
        {/* The premise, on every visit: a player not told it discovers it through rejection. */}
        <p className="panel__body">{PREMISE}</p>
        <div className="start-gate__go">
          <PerchedBee facing="right" />
          <button type="button" className="button start-gate__start" onClick={onStart} autoFocus>
            Start
          </button>
        </div>
        {speechSupported() && (
          <p className="panel__note">The word is read aloud, so have the sound on.</p>
        )}
      </section>
    </>
  );
}

// --- The Seed Word -------------------------------------------------------------

function Seed({ session, perched }: { session: Session; perched: boolean }) {
  const { puzzle } = session;
  const word = puzzle.seed.word;

  // Speaking lives in the boot path, not here: the first utterance of a visit
  // has to come out of the start tap's own handler or iOS never plays it. The
  // visible respelling below stays the source of truth regardless of the audio.

  return (
    <>
      <SeedWordText word={word} perched={perched} />
      <div className="seed__said">
        <p className="seed__respelling">{puzzle.seedRespelling}</p>
        {speechSupported() && (
          <button
            type="button"
            className="link"
            onClick={() => speak(word)}
            aria-label={`Hear it again: “${word}”`}
          >
            Hear it again
          </button>
        )}
      </div>
    </>
  );
}

// --- Modal dialogs: the completion overlay and the give-up gate ----------------

/** Focus moves to the way out as a dialog opens, and Escape takes it, for both dialogs. */
function useDialogKeys(focusRef: React.RefObject<HTMLElement>, onEscape: () => void): void {
  useEffect(() => {
    focusRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onEscape();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusRef, onEscape]);
}

// --- Puzzle-complete overlay ---------------------------------------------------

/**
 * Dismiss-required, so completion cannot be missed: players kept submitting
 * without realising no Answers were left. Both actions return to the board.
 */
function CompletionOverlay({
  score,
  rank,
  onDismiss,
}: {
  score: number;
  rank: ReactNode;
  onDismiss: () => void;
}) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  useDialogKeys(primaryRef, onDismiss);

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="complete-title"
    >
      <div className="dialog">
        <button
          type="button"
          className="close dialog__close"
          onClick={onDismiss}
          aria-label="Close"
        >
          ×
        </button>
        <h2 id="complete-title" className="dialog__title">
          Puzzle complete!
        </h2>
        <p className="dialog__body">
          Thou hast rhymed it all. Final Score <b>{score}</b>, Rank <b>{rank}</b>.
        </p>
        <div className="dialog__actions">
          <button ref={primaryRef} type="button" className="button" onClick={onDismiss}>
            Keep hunting for Bonus Words
          </button>
        </div>
      </div>
    </div>
  );
}

// --- The Reveal: confirmation, ended notice, and the missed lists --------------

/**
 * A Reveal ends the Session for good, so it asks first and says how many Answers
 * are left. "Keep playing" holds the focus, so Enter or Escape backs out.
 */
function GiveUpConfirm({
  remaining,
  onConfirm,
  onCancel,
}: {
  remaining: number;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useDialogKeys(cancelRef, onCancel);

  return (
    <div
      className="dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="give-up-title"
    >
      <div className="dialog">
        <h2 id="give-up-title" className="dialog__title">
          Give up and reveal?
        </h2>
        <p className="dialog__body">
          {remaining === 1
            ? "There is still 1 Answer out there."
            : `There are still ${remaining} Answers out there.`}{" "}
          Revealing ends this Puzzle: your Score and Rank stop here, and you can’t
          submit any more words.
        </p>
        <div className="dialog__actions">
          <button ref={cancelRef} type="button" className="button" onClick={onCancel}>
            Keep playing
          </button>
          <button type="button" className="button button--plain" onClick={onConfirm}>
            Reveal the Answers
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * `gaveUp` is the Session's own outcome: a player who found every Answer and
 * asked only for the Bonus Words has not given up.
 */
function EndedNotice({
  gaveUp,
  score,
  rank,
  children,
}: {
  gaveUp: boolean;
  score: number;
  rank: ReactNode;
  children: ReactNode;
}) {
  // The control that ended the Session is at the foot of the page and goes when
  // it is taken, which would leave the player down there with focus nowhere. So
  // focus comes to the notice, and the page with it.
  const noticeRef = useRef<HTMLDivElement>(null);
  useEffect(() => noticeRef.current?.focus(), []);

  return (
    <div ref={noticeRef} className="ended" tabIndex={-1}>
      <div role="status" aria-live="polite">
        <p className="ended__title">
          {gaveUp ? "Session over. Answers revealed." : "Session over. Everything revealed."}
        </p>
        <p className="ended__detail">
          Final Score <b>{score}</b>, Rank <b>{rank}</b>. Start a new Puzzle to play again.
        </p>
      </div>
      {children}
    </div>
  );
}

/** Rendered below the found lists and styled as misses; each group drops itself when empty. */
function MissedWords({ answers, bonus }: { answers: PuzzleEntry[]; bonus: PuzzleEntry[] }) {
  return (
    <>
      <MissedGroup title="Answers you missed" entries={answers} />
      <MissedGroup title="Bonus Words you missed" entries={bonus} bonus />
    </>
  );
}

/** One revealed group, or nothing at all when the player missed none of it. */
function MissedGroup({
  title,
  entries,
  bonus = false,
}: {
  title: string;
  entries: PuzzleEntry[];
  bonus?: boolean;
}) {
  if (entries.length === 0) return null;

  return (
    <section className="words__group" aria-label={title}>
      <h2 className="words__title">
        {title}, {entries.length}
      </h2>
      <ul className="words__list words__list--missed">
        {entries.map((entry) => (
          <li key={entry.word} className="words__item words__item--missed">
            {/* The respelling shows why the word rhymed — the whole point of
                seeing it, in a game adjudicated on sound (ADR-0001). */}
            <span>
              {bonus && "★ "}
              {entry.word}
            </span>
            <span className="words__respelling">{entry.respelling}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// --- The Rank: the line a phone reads, and the ladder --------------------------

/** A phone's only: the ladder is far down the page there, and `styles.css` hides this on a computer. */
function RankLine({ session, kind }: { session: Session; kind: PuzzleKind }) {
  const toGo = rankStillToGo(session);
  return (
    <div className="rank-line">
      <p className="rank-line__standing">
        <span>
          <b>
            <HeldRank session={session} />
          </b>
          , {session.score()} points
        </span>
        {!session.ended && toGo !== null && <span>{toGo}</span>}
      </p>
      <ShareRank session={session} kind={kind} />
    </div>
  );
}

function rankStillToGo(session: Session): string | null {
  const next = session.nextRank();
  if (next === null) return "Every Answer found";
  if (session.rank().index + 1 === topRankIndex(session)) return null; // see RankLadder
  return `${next.pointsAway} to ${next.label}`;
}

function topRankIndex(session: Session): number {
  return session.ladder().length - 1;
}

function HeldRank({ session }: { session: Session }) {
  const { label, index } = session.rank();
  return <RankName label={label} top={index === topRankIndex(session)} />;
}

function RankName({ label, top }: { label: string; top: boolean }) {
  return <span className={top ? "rank-shakespeare" : undefined}>{label}</span>;
}

/**
 * Every Rank the player can see, highest first, with the Score that reaches it
 * and the player's own filled in.
 */
function RankLadder({ session, kind }: { session: Session; kind: PuzzleKind }) {
  const held = session.rank().index;
  const top = topRankIndex(session);
  // The top Rank is an easter egg, not a goal: a player aims for a good share of
  // the Answers, so nothing names it until the Session holds it.
  const shown = held === top ? session.ladder() : session.ladder().slice(0, top);
  const ranks = shown.map(({ label, points }, index) => (
    <li key={label} className={ladderRankClass(index, held)} aria-current={index === held || undefined}>
      <RankName label={label} top={index === top} />
      {index === held && <ShareRank session={session} kind={kind} />}
      <span className="ladder__points">{points}</span>
    </li>
  ));

  return (
    <section className="ladder" aria-label="Rank ladder">
      <h2 className="ladder__title">Score {session.score()}</h2>
      <ol reversed>{ranks.reverse()}</ol>
    </section>
  );
}

function ladderRankClass(index: number, held: number): string {
  if (index === held) return "ladder__rank ladder__rank--held";
  return index < held ? "ladder__rank ladder__rank--reached" : "ladder__rank";
}

// --- Sharing the Rank ----------------------------------------------------------

/**
 * Beside the Rank, not on the Rank-change banner, whose timer would make sharing
 * a snap decision. Absent on Free Play, which is nobody else's and is not kept.
 */
function ShareRank({ session, kind }: { session: Session; kind: PuzzleKind }) {
  if (kind !== "daily") return null;
  return (
    <ShareRankButton
      label={session.rank().label}
      ladder={session.context.config.rankLadder}
    />
  );
}

/** How long the share confirmation lingers before it clears itself. */
const SHARE_NOTICE_MS = 4000;

/** A share sheet is its own confirmation; only the invisible clipboard write is announced. */
const SHARE_NOTICE: Record<ShareOutcome, string | null> = {
  shared: null,
  copied: "✓ Link copied",
  dismissed: null,
  failed: "⚠ Couldn’t share",
};

/**
 * Takes a label and a ladder rather than the `Session`, so sharing cannot alter
 * a Puzzle or disclose an unfound Answer. A browser with neither a share sheet
 * nor a clipboard gets no control at all.
 */
function ShareRankButton({ label, ladder }: { label: string; ladder: LadderRank[] }) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [sharing, setSharing] = useState(false);
  const capabilities = browserShareCapabilities();

  // The confirmation is a flash rather than a state the board sits in: left
  // standing it would still be there beside a Rank the player has since passed.
  // The control itself is permanent — it is the message that is timed.
  useEffect(() => {
    if (outcome === null) return;
    const timer = setTimeout(() => setOutcome(null), SHARE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  if (capabilities.share === undefined && capabilities.copy === undefined) return null;

  async function share() {
    // A second press while a share sheet is open would open a second sheet. The
    // button stays enabled through it regardless: disabling would drop the focus
    // a keyboard player is standing on, to settle a race this guard settles.
    if (sharing) return;
    setOutcome(null);
    setSharing(true);
    try {
      // The dev server has written no `/share/` pages, so it links to the built origin.
      const origin = import.meta.env.DEV ? __SHARE_ORIGIN__ : window.location.origin;
      const context = { origin, ladder, ...capabilities };
      setOutcome(await shareRank({ label }, context));
    } finally {
      setSharing(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="link share"
        onClick={share}
        aria-busy={sharing}
        aria-label={`Share your Rank: ${label}`}
      >
        Share
      </button>
      {/* Rendered whether or not it has anything to say, so the live region is
          on the page before the text arrives — one inserted along with its
          message is announced unreliably. */}
      <span className="share-notice" role="status" aria-live="polite">
        {outcome === null ? "" : SHARE_NOTICE[outcome]}
      </span>
    </>
  );
}

/** Both are bound: called detached from their owner, they throw. */
function browserShareCapabilities(): Pick<ShareContext, "share" | "copy"> {
  const clipboard: Clipboard | undefined = navigator.clipboard;
  return {
    share: typeof navigator.share === "function" ? (data) => navigator.share(data) : undefined,
    copy:
      typeof clipboard?.writeText === "function" ? (text) => clipboard.writeText(text) : undefined,
  };
}

// --- Per-Submission feedback: every Verdict rendered distinctly (ADR-0005) -----
//
// Keep a glyph only where it encodes a verdict: the star is all that separates a
// Bonus Word from an Answer. A glyph that decorates a label reads as machine-made.

/** Plain-English messages for the closed rejection set — one distinct line each. */
function Feedback({ result, seed }: { result: SubmissionResult; seed: SeedWord }) {
  const { verdict, word, scoreDelta } = result;

  if (!isAccepted(verdict)) {
    return (
      <p className="feedback" role="status" aria-live="polite">
        <span>
          ✗ <b className="feedback__word">{word}</b> {REJECTION_MESSAGE[verdict.reason]}
        </span>
        {/* A Session Record carries rejected words, but only the player can say a
            rejection is wrong, so this control is the sensor for that. */}
        <ShouldCountButton
          word={word}
          seed={seed}
          verdict={verdict.reason}
          engineRespelling={verdict.respelling ?? null}
        />
      </p>
    );
  }

  if (verdict.outcome === "answer") {
    return (
      <p className="feedback" role="status" aria-live="polite">
        <span>
          ✓ <b className="feedback__word">{word}</b>, {scoreDelta} points
        </span>
      </p>
    );
  }

  // Every word shown as a Bonus Word can be Appealed, since the player cannot
  // tell them apart (ADR-0020).
  const appealed = appealedVerdict(verdict);
  return (
    <p className="feedback" role="status" aria-live="polite">
      <span>
        ★ <b className="feedback__word">{word}</b> is a Bonus Word!
      </span>
      {appealed !== null && (
        <ShouldCountButton
          word={word}
          seed={seed}
          verdict={appealed}
          engineRespelling={isTiered(verdict) ? verdict.respelling : null}
        />
      )}
    </p>
  );
}

/**
 * One tap sends everything a ruling needs, so the player never retypes the word.
 * Fire-and-forget with no retry: the verdict was already reached in the browser
 * (ADR-0013), so a failed report costs a report, never a Puzzle.
 */
function ShouldCountButton({
  word,
  seed,
  verdict,
  engineRespelling,
}: {
  word: string;
  seed: SeedWord;
  verdict: AppealedVerdict;
  engineRespelling: string | null;
}) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function appeal() {
    if (status === "sending" || status === "sent") return;
    setStatus("sending");
    try {
      const res = await fetch(APPEAL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          word,
          seedWord: seed.word,
          seedRhymeKey: seed.rhymeKey,
          reason: verdict,
          engineRespelling,
        }),
      });
      setStatus(res.ok ? "sent" : "error");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <span role="status" aria-live="polite">
        ✓ thanks, sent
      </span>
    );
  }

  return (
    <button
      type="button"
      className="link"
      onClick={appeal}
      disabled={status === "sending"}
      title="Tell us this word should have counted"
    >
      {status === "error" ? "⚠ didn’t send, retry" : "＋ should count"}
    </button>
  );
}

const RANK_BANNER_MS = 4000;

function RankBanner({ label, top }: { label: string; top: boolean }) {
  // Re-keyed by the parent on every Rank change, so each banner restarts this timer.
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), RANK_BANNER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;

  return (
    <p className="rank-banner" role="status" aria-live="polite">
      New Rank:{" "}
      <b>
        <RankName label={label} top={top} />
      </b>
      !
    </p>
  );
}

// --- The found lists -----------------------------------------------------------

function FoundSessionWords({ session }: { session: Session }) {
  return (
    <FoundWords
      answers={session.foundAnswers}
      bonus={session.foundBonus}
      totalAnswers={session.progress().totalAnswers}
      pointsFor={(word) => session.pointsFor(word)}
      ended={session.ended}
    />
  );
}
