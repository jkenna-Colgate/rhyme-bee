import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { appealReport, type AppealReport } from "../../src/appeal.ts";
import { playableSeeds } from "../../src/curation.ts";
import type { PuzzleEntry, RhymeIndex, SeedWord } from "../../src/rhymeIndex.ts";
import { localCalendarDate } from "../../src/schedule.ts";
import type { LadderRank } from "../../src/scoring.ts";
import type { Session, SubmissionResult } from "../../src/session.ts";
import { isAccepted, REJECTION_MESSAGE } from "../../src/verdict.ts";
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
  const pool = useMemo(() => playableSeeds(index), [index]);

  // Read once: `markVisited` fires on the start tap, and the Tutorial being played
  // must not change underneath the player. Still kept while the Tutorial is off, so
  // the flag is truthful when it returns.
  const [firstVisit] = useState(isFirstVisit);

  const date = useMemo(() => localCalendarDate(), []);

  // Resolved even outside the Daily Puzzle, for the way back to it.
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

  function onNewPuzzle() {
    if (pool.length === 0) return;
    newPuzzle(freePlayPuzzle(index, pool));
    setField("");
    setConfirming(false);
    inputRef.current?.focus();
  }

  // A control rather than an advance at a Puzzle's end: a stuck player should not have to finish to leave.
  function onDailyPuzzle() {
    if (daily === null) return;
    newPuzzle(daily);
    setField("");
    setConfirming(false);
    inputRef.current?.focus();
  }

  if (!started) return <StartGate kind={kind} date={date} onStart={start} panelRef={gateRef} />;

  // At the foot of the page while a Session is in play, and with the notice once it
  // has ended, since by then the lists of missed words stand between the player and
  // the foot of the page.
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
        {kind !== "daily" && daily !== null && (
          <button type="button" className="link" onClick={onDailyPuzzle}>
            Today’s Puzzle
          </button>
        )}
        {/* Up here because a phone shows the foot of the page only past the whole ladder. */}
        <FeedbackButton session={session} />
      </Masthead>

      {/* A phone shows these one under another, in this order. A computer moves the
          ladder to a column on the right (`styles.css`). */}
      <div className="puzzle" ref={puzzleRef}>
        <section className="panel panel--play" aria-label="Seed Word">
          <Seed session={session} perched={perches(departure)} />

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

              {/* Re-keyed on `seq` to restart the banner's timer, with distinct prefixes:
                  a shared key made React drop the banner's fiber and leave an orphan
                  node on screen forever. */}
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
          <FoundSessionWords key={puzzleSeq} session={session} />
          {session.ended && <MissedWords answers={missed.answers} bonus={missed.bonus} />}
        </div>

        <RankLadder session={session} kind={kind} />
      </div>

      {!session.ended && (
        <footer className="puzzle__foot">
          {/* With every Answer found there is nothing to give up, so no confirmation. */}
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

const EDITION: Record<Exclude<PuzzleKind, "daily">, string> = {
  tutorial: "Warm-up",
  free: "Free play",
};

const START_TITLE: Record<PuzzleKind, string> = {
  daily: "Today’s puzzle",
  tutorial: `Welcome to ${GAME_NAME}`,
  free: "Free play",
};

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

function Seed({ session, perched }: { session: Session; perched: boolean }) {
  const { puzzle } = session;
  const word = puzzle.seed.word;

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

/** Dismiss-required, so completion cannot be missed: players kept submitting without realising no Answers were left. */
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

/** "Keep playing" holds the focus, so Enter or Escape backs out. */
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

/** `gaveUp` is false for a player who found every Answer and asked only for the Bonus Words. */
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
  // The control that ended the Session goes when it is taken, which would leave the
  // player at the foot of the page with focus nowhere.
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

function MissedWords({ answers, bonus }: { answers: PuzzleEntry[]; bonus: PuzzleEntry[] }) {
  return (
    <>
      <MissedGroup title="Answers you missed" entries={answers} />
      <MissedGroup title="Bonus Words you missed" entries={bonus} bonus />
    </>
  );
}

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
            {/* The respelling shows why the word rhymed, in a game adjudicated on sound (ADR-0001). */}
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

/**
 * Beside the Rank, not on the Rank-change banner, whose timer would make sharing a
 * snap decision. Absent on Free Play, which is nobody else's.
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

const SHARE_NOTICE_MS = 4000;

/** A share sheet is its own confirmation; only the invisible clipboard write is announced. */
const SHARE_NOTICE: Record<ShareOutcome, string | null> = {
  shared: null,
  copied: "✓ Link copied",
  dismissed: null,
  failed: "⚠ Couldn’t share",
};

function ShareRankButton({ label, ladder }: { label: string; ladder: LadderRank[] }) {
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);
  const [sharing, setSharing] = useState(false);
  const capabilities = browserShareCapabilities();

  // Left standing, the confirmation would still be there beside a Rank the player has since passed.
  useEffect(() => {
    if (outcome === null) return;
    const timer = setTimeout(() => setOutcome(null), SHARE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [outcome]);

  if (capabilities.share === undefined && capabilities.copy === undefined) return null;

  async function share() {
    // A second press would open a second sheet. The button stays enabled all the
    // same, because disabling it would drop a keyboard player's focus.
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
      {/* Always on the page: a live region inserted along with its message is
          announced unreliably. */}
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

// Keep a glyph only where it encodes a verdict: the star is all that separates a
// Bonus Word from an Answer. A glyph that decorates a label reads as machine-made.
function Feedback({ result, seed }: { result: SubmissionResult; seed: SeedWord }) {
  const { verdict, word, scoreDelta } = result;
  const report = appealReport(seed, word, verdict);

  if (!isAccepted(verdict)) {
    return (
      <p className="feedback" role="status" aria-live="polite">
        <span>
          ✗ <b className="feedback__word">{word}</b> {REJECTION_MESSAGE[verdict.reason]}
        </span>
        {report !== null && <ShouldCountButton report={report} />}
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
  return (
    <p className="feedback" role="status" aria-live="polite">
      <span>
        ★ <b className="feedback__word">{word}</b> is a Bonus Word!
      </span>
      {report !== null && <ShouldCountButton report={report} />}
    </p>
  );
}

/** A failed report costs a report, never a Puzzle: the verdict was already reached in the browser (ADR-0013). */
function ShouldCountButton({ report }: { report: AppealReport }) {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function appeal() {
    if (status === "sending" || status === "sent") return;
    setStatus("sending");
    try {
      const res = await fetch(APPEAL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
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
