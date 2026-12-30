import type { AddTarget, DeferredOutcome, WordOutcome } from "../../../scripts/editor/addOutcome.ts";
import type { RhymeKey } from "../../../src/phonology.ts";
import {
  MAX_QUEUED_WORDS,
  aimClash,
  aimHeldFor,
  type AddSubmitResult,
} from "./add.ts";
import { InFlight } from "./InFlight.tsx";
import { failureFor } from "./disagreement.ts";
import { ReadsElsewhere } from "./ReadsElsewhere.tsx";
import { SeedWordChecks } from "./SeedWordChecks.tsx";
import { pendingWork, type EditorStatus } from "./status.ts";
import type { Adder } from "./useAdder.ts";
import type { Disagreer } from "./useDisagreement.ts";
import type { Corrector } from "./useCorrector.ts";
import { CorrectionPanel } from "./CorrectionView.tsx";
import { honestReading } from "./correction.ts";

export function AddQueueView({
  date,
  rhymeKey,
  adder,
  disagreer,
  corrector,
  status,
}: {
  date: string;
  rhymeKey: RhymeKey;
  adder: Adder;
  disagreer: Disagreer;
  corrector?: Corrector;
  status: EditorStatus | null;
}) {
  const { queue, typed, setTyped } = adder;
  const busy = adder.inFlight !== null;
  const running = adder.inFlight === "typed";
  // Each is null or the sentence to show. `takes` shuts the entry: a word typed here could not join
  // the standing queue. `held` shuts Submit, which would replace the screen with another day.
  const takes = aimClash(adder.aim, { kind: "day", date });
  const held = aimHeldFor(adder.aim, date);

  const queueTyped = () => {
    adder.queueWord(typed, { kind: "day", date });
    // Cleared even on a refusal, so the next word is not typed onto the end of it.
    setTyped("");
  };

  return (
    <section className="editor-add">
      {/* A queue raised from a Candidate is not aimed at the day's key. */}
      <h3>
        Add missing words{" "}
        <span className="editor-muted">
          aimed at <code>{adder.aim?.kind === "key" ? adder.aim.rhymeKey : rhymeKey}</code>
        </span>
      </h3>

      <p className="editor-add-note">
        Words queue here and cost nothing until you submit. Submit gives each queued word a reading,
        writes what it can to <code>data/supplement.csv</code>, rebuilds the Rhyme Index and
        re-reads this day from the artifact that rebuild produced. A word that is a name is refused,
        and one that already reads correctly is left alone. It writes no Tier verdict and no
        demotion — those are on disk already, made when you clicked them, and an empty queue submits
        the rebuild alone so a night of them can be folded in without adding a word first.
      </p>

      <form
        className="editor-add-entry"
        onSubmit={(event) => {
          event.preventDefault();
          queueTyped();
        }}
      >
        <label className="editor-add-field">
          Word
          <input
            type="text"
            value={typed}
            autoComplete="off"
            spellCheck={false}
            disabled={busy || takes !== null}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="editor-add-queue"
          disabled={busy || typed === "" || takes !== null}
        >
          Queue
        </button>
      </form>

      {/* Hidden while the queue is held: a refusal still standing then is from the day just
          left. */}
      {adder.error !== null && takes === null && (
        <p className="editor-add-refused">{adder.error}</p>
      )}

      {takes !== null && <p className="editor-add-held">{takes}</p>}

      <Queued adder={adder} />

      <div className="editor-add-submit">
        <button
          type="button"
          className="editor-submit"
          disabled={!pendingWork(queue.length, status) || busy || held !== null}
          onClick={() => void adder.submit(date)}
        >
          {running ? "Submitting…" : submitLabel(queue.length)}
        </button>
        {running && <SubmitInFlight count={queue.length} elapsedMs={adder.elapsedMs} />}
      </div>

      {adder.submitError?.from === "typed" && (
        <p className="editor-write-failed">{adder.submitError.message}</p>
      )}

      {adder.result !== null && (
        <Submitted result={adder.result} disagreer={disagreer} corrector={corrector} />
      )}
    </section>
  );
}

function submitLabel(queued: number): string {
  if (queued === 0) return "Rebuild and re-read";
  return queued === 1 ? "Submit 1 word" : `Submit ${queued} words`;
}

function Queued({ adder }: { adder: Adder }) {
  if (adder.queue.length === 0) {
    return (
      <p className="editor-muted">
        Nothing queued. Type a word the day is missing — nothing is written until you submit.
      </p>
    );
  }
  return (
    <ul className="editor-queued">
      {adder.queue.map((word) => (
        <li key={word}>
          <button
            type="button"
            className="editor-queued-word"
            title={`Take ${word} back out of the queue`}
            disabled={adder.inFlight !== null}
            onClick={() => adder.unqueueWord(word)}
          >
            <span className="editor-queued-text">{word}</span>
            <span className="editor-queued-remove" aria-hidden="true">
              ×
            </span>
            <span className="editor-visually-hidden">remove</span>
          </button>
        </li>
      ))}
      {adder.queue.length >= MAX_QUEUED_WORDS && (
        <li className="editor-muted">Queue is full — submit these, then queue the rest.</li>
      )}
    </ul>
  );
}

function SubmitInFlight({ count, elapsedMs }: { count: number; elapsedMs: number }) {
  return (
    <InFlight
      count={count}
      elapsedMs={elapsedMs}
      doing={
        <>
          writing {count === 1 ? "the word" : "the words"}, then rebuilding the Rhyme Index
          (about 2 seconds)
        </>
      }
      leaving="Nothing is lost if it does: every word is written or recorded as deferred."
    />
  );
}

function Submitted({
  result,
  disagreer,
  corrector,
}: {
  result: AddSubmitResult;
  disagreer: Disagreer;
  corrector?: Corrector;
}) {
  const { outcome, rebuilt, readout } = result;
  const written = outcome?.words.filter((w) => w.outcome === "written").length ?? 0;
  const deferred = outcome?.words.filter((w) => w.outcome === "deferred").length ?? 0;
  const nothingQueued = outcome === null;
  const standingFailure = failureFor(disagreer.failure, outcome?.seed ?? null);

  return (
    <section className="editor-written">
      {nothingQueued ? (
        <p>
          No words were queued, so nothing was written. What was already on disk — Tier verdicts,
          demotions, earlier adds — is what the rebuild below folded in.
        </p>
      ) : (
        <p>
          <strong>{written}</strong> {written === 1 ? "reading" : "readings"} written to{" "}
          <code>data/supplement.csv</code>, <strong>{deferred}</strong>{" "}
          {deferred === 1 ? "word" : "words"} deferred.
        </p>
      )}

      {rebuilt.ok ? (
        readout === null ? (
          <p className="editor-write-failed">
            The Rhyme Index was rebuilt, but this day could not be read back from it.
            {!nothingQueued && " The words above are written;"} reload to see the day.
          </p>
        ) : (
          <p className="editor-reach">
            The Rhyme Index was rebuilt and this day re-read from it — the figures above are the new
            artifact’s.
          </p>
        )
      ) : (
        <p className="editor-write-failed">
          {nothingQueued ? (
            <>
              <code>npm run build:index</code> failed, so this day is still being read off the
              artifact from before your corrections. Nothing was lost — they are on disk. Run it
              yourself and reload.
            </>
          ) : (
            <>
              The words above are written, but <code>npm run build:index</code> failed, so this day
              is still the one from before them. Run it yourself and reload.
            </>
          )}
          <br />
          <code className="editor-add-buildlog">{rebuilt.error}</code>
        </p>
      )}

      {standingFailure !== null && (
        <p className="editor-write-failed">
          {standingFailure} <strong>Nothing was recorded</strong> — the disagreement is still only
          on this screen.
        </p>
      )}

      {!nothingQueued && (
        <ul className="editor-add-outcomes">
          {outcome.words.map((word) => (
            <li key={word.word} className={`editor-add-outcome editor-add-${word.outcome}`}>
              <strong>{word.word}</strong> —{" "}
              <WordOutcomeLine
                word={word}
                aim={outcome}
                disagreer={disagreer}
                corrector={corrector}
              />
            </li>
          ))}
        </ul>
      )}

      <SeedWordChecks checks={result.seedWords} />
    </section>
  );
}

function WordOutcomeLine({
  word,
  aim,
  disagreer,
  corrector,
}: {
  word: WordOutcome;
  /** From the outcome rather than the day on screen, which may have moved since. */
  aim: AddTarget;
  disagreer: Disagreer;
  corrector?: Corrector;
}) {
  const { target } = aim;
  switch (word.outcome) {
    case "refused-name":
      return (
        <>refused: it is a Proper Noun, and a Proper Noun stays one however well it rhymes.</>
      );
    case "already-reads":
      return (
        <>
          already reads on <code>{target}</code> — the reading an add would have written is there
          already, so nothing was written. Whether it is an Answer, a Bonus Word or in neither list
          is its wordhood and its Tier, which an add does not touch.
        </>
      );
    case "reads-on-another-key":
      return <ReadsElsewhere word={word} aim={aim} disagreer={disagreer} />;
    case "written":
      return (
        <>
          written as <code>{word.phonemes.join(" ")}</code>
          {word.composed === null ? (
            <> — no compound split reached the key, so an agent authored it and it was verified.</>
          ) : (
            <>
              {" "}
              — composed from {word.composed.head.word} + {word.composed.tail.word}.
            </>
          )}
        </>
      );
    case "deferred":
      return <Deferral word={word} target={target} corrector={corrector} />;
    default: {
      const exhaustive: never = word;
      throw new Error(`unreachable word outcome: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function Deferral({
  word,
  target,
  corrector,
}: {
  word: DeferredOutcome;
  target: RhymeKey;
  corrector?: Corrector;
}) {
  if (word.reason === "agent-unavailable") {
    return (
      <>
        deferred: no compound split reached <code>{target}</code> and the agent did not answer.
        Recorded in <code>data/deferred-readings.jsonl</code> for a later pass.
      </>
    );
  }
  return (
    <>
      deferred: no compound split reached <code>{target}</code>, and the agent proposed{" "}
      <code>{word.proposed?.join(" ")}</code>, which does not. Recorded in{" "}
      <code>data/deferred-readings.jsonl</code> for a later pass.
      {/* A refused proposal may be the word's honest reading, and approving it is what tells a
          player "not on our rhyme list" rather than "not a word we know". */}
      {corrector !== undefined && word.proposed !== null && (
        <CorrectionPanel
          word={word.word}
          rhymeKey={target}
          current={[]}
          corrector={corrector}
          standing={honestReading(word.word, target, word.proposed)}
        />
      )}
    </>
  );
}
