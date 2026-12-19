/**
 * The pasted rhyme list panel: what the day already covers collapses to a
 * count, and the residue splits on wordhood, best known first. The index
 * rejects a word it cannot pronounce and a word it has never heard of alike, as
 * `not-a-known-word`, so the split is what tells them apart. There is no Tier
 * control: Tier follows knownness (ADR-0003, ADR-0015). It works against the
 * day's one Rhyme Key, as the list was queried and as composition aims
 * (ADR-0014).
 */

import { DEMOTION_REASONS, type DemotionReason } from "../../../src/demotions.ts";
import type { DayReadout, ScheduledDayReadout } from "../../../scripts/editorDay.ts";
import { DEMOTION_LABEL, DEMOTION_TITLE } from "./demote.ts";
import { InFlight } from "./InFlight.tsx";
import {
  pileToAccept,
  type DemotableWord,
  type OmittedAnswer,
  type ReadsElsewhereWord,
  type WordWithoutReading,
} from "./pastedList.ts";
import type { Adder } from "./useAdder.ts";
import type { Demoter } from "./useDemoter.ts";
import type { Paste } from "./usePastedList.ts";

/** Knownness as the readout shows it, and what an absent row is called. */
function knownnessLabel(knownness: number | null): string {
  return knownness === null ? "no prevalence row" : knownness.toFixed(2);
}

export function PastedListView({
  readout,
  paste,
  adder,
  demoter,
}: {
  readout: DayReadout | null;
  paste: Paste;
  adder: Adder;
  demoter: Demoter;
}) {
  const day = readout !== null && readout.outcome === "day" ? readout : null;
  const { pasted, covered, residue, piles } = paste.list;

  return (
    <div className="editor-paste">
      {day === null ? (
        // Not an alarm: the date control is right above, and a paste typed
        // against no day is still in the box when one arrives.
        <p className="editor-muted">
          No day on screen to match a list against. Pick a scheduled date above.
        </p>
      ) : (
        <p className="editor-paste-aim">
          Matching against <strong>{day.seed}</strong> —{" "}
          <code className="editor-key">{day.rhymeKey}</code>. Query your rhyme list for that
          word, and paste what it gives you.
        </p>
      )}

      <label className="editor-paste-box">
        <span>Third-party rhyme list</span>
        <textarea
          value={paste.text}
          rows={6}
          spellCheck={false}
          placeholder={"One word per line, or comma-separated.\nPaste as much as you like."}
          onChange={(event) => paste.setText(event.target.value)}
        />
      </label>

      {/* Entries split on newlines, commas and tabs, never spaces, so a
          space-separated paste arrives as one entry and is dropped. Saying so
          keeps the box from reading as broken. */}
      {paste.text.trim() !== "" && pasted === 0 && (
        <p className="editor-paste-unread">
          Nothing in that paste looked like a word. Entries are read one per line or
          separated by commas — a list of words separated by spaces reads as a single
          phrase, and phrases are dropped.
        </p>
      )}

      {day !== null && pasted > 0 && (
        <>
          <p className="editor-paste-covered">
            <strong>{covered}</strong> of {pasted} already covered by the day — as Answers or
            as Bonus Words.
          </p>

          {residue.length === 0 && (
            <p className="editor-muted">The day covers every word on the list.</p>
          )}

          {piles === null ? (
            <ResidueUnlooked paste={paste} />
          ) : (
            <>
              {/* First, and quieter: it is small, read-only and holds no work. */}
              <OmittedAnswersPile words={piles.omittedAnswers} />
              <WithoutReadingPile
                words={piles.withoutReading}
                refused={paste.refused}
                day={day}
                adder={adder}
              />
              <ReadsElsewherePile words={piles.readsElsewhere} />
              <DemotablePile
                words={piles.demotable}
                demoter={demoter}
                onDismiss={paste.dismiss}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** The residue before anyone has asked what is in it, and the button that asks. */
function ResidueUnlooked({ paste }: { paste: Paste }) {
  const { residue, lookup } = paste.list;

  // A paste that covers the whole day and adds nothing to it leaves the lookup
  // with nothing to ask about, and the line above has already said so.
  if (lookup.length === 0) return null;

  return (
    <section className="editor-list">
      {residue.length > 0 && (
        <h3>
          Not in the day <span className="editor-muted">({residue.length})</span>
        </h3>
      )}
      <p className="editor-paste-note">
        {residue.length > 0 &&
          "Nominations, not Answers: nothing here has been held against the day’s Rhyme Key. "}
        The lookup reads the day’s own Answers back as well, so it can show which of them
        the list leaves out.
      </p>
      <p>
        <button type="button" onClick={() => void paste.look()} disabled={paste.looking}>
          {paste.looking ? "Looking…" : `Look up ${lookup.length} words`}
        </button>
      </p>
      {paste.error !== null && <p className="editor-error">{paste.error}</p>}
      <ul className="editor-paste-words">
        {residue.map((word) => (
          <li key={word}>{word}</li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The main pile: words the game admits and cannot pronounce, best known first,
 * and one button that accepts the lot in one request, for one append, one
 * rebuild and one re-read. A word with no prevalence row is ordered last, not
 * dropped: it is already a Bonus Word, the kind of find a player digs for. A
 * word whose sourced reading was refused stays out of the batch, with a retry
 * of its own.
 */
function WithoutReadingPile({
  words,
  refused,
  day,
  adder,
}: {
  words: readonly WordWithoutReading[];
  /** Every reading sourced for this key and refused this sitting, kept by `usePastedList` since one outcome lasts one request. */
  refused: ReadonlyMap<string, string>;
  day: ScheduledDayReadout;
  adder: Adder;
}) {
  const batch = pileToAccept(words, refused);

  return (
    <section className="editor-list">
      <h3>
        Has wordhood, no reading <span className="editor-muted">({words.length})</span>
      </h3>
      {words.length === 0 ? (
        <p className="editor-muted">(none — nothing on the list is a word we cannot read)</p>
      ) : (
        <>
          <p className="editor-paste-note">
            Best known first. Knownness orders this pile and never shortens it, and the
            Answer/Bonus Word split follows it on its own.
          </p>

          <div className="editor-paste-accept">
            <button
              type="button"
              // Disabled on any batch in flight, this panel's or the day tab's:
              // both write the same file and run the same rebuild.
              disabled={adder.inFlight !== null || batch.words.length === 0}
              onClick={() => void adder.accept(batch.words, day.date)}
            >
              {adder.inFlight === "pasted"
                ? "Accepting…"
                : `Accept these ${batch.words.length} words`}
            </button>
            <p className="editor-paste-note">
              One request, one rebuild, one re-read.{" "}
              {batch.composes === 0
                ? "None of them composes from a compound split, so each one is asked of an agent."
                : `${batch.composes} of them compose from a compound split and are written straight away; the rest are asked of an agent.`}{" "}
              An accepted word applies to every Puzzle it appears in, not only this day.
            </p>
          </div>

          {adder.inFlight === "pasted" && (
            <AcceptInFlight count={batch.words.length} elapsedMs={adder.elapsedMs} />
          )}
          {/* This panel's own failures: a day-tab Submit's sentence is about a queue not here. */}
          {adder.submitError?.from === "pasted" && (
            <p className="editor-error">{adder.submitError.message}</p>
          )}

          <ul className="editor-paste-rows">
            {words.map((entry) => {
              const proposed = refused.get(entry.word);
              return (
                <li key={entry.word}>
                  <span className="editor-paste-word">{entry.word}</span>
                  <span className="editor-muted">{knownnessLabel(entry.knownness)}</span>
                  {entry.composed !== null && (
                    <span className="editor-paste-composed">
                      composes: {entry.composed.head.word} + {entry.composed.tail.word}
                    </span>
                  )}
                  {proposed !== undefined && (
                    <Refused word={entry.word} proposed={proposed} day={day} adder={adder} />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * A word whose agent-authored reading verification refused, shown respelled so
 * it does not silently fail every accept. The retry is per word: the agent is
 * not deterministic, and asking again should be the editor's call.
 */
function Refused({
  word,
  proposed,
  day,
  adder,
}: {
  word: string;
  proposed: string;
  day: ScheduledDayReadout;
  adder: Adder;
}) {
  return (
    <span className="editor-paste-refused">
      the reading sourced for it was <strong>{proposed}</strong>, which is not{" "}
      <code className="editor-key">{day.rhymeKey}</code> — held back from the bulk accept.{" "}
      <button
        type="button"
        disabled={adder.inFlight !== null}
        onClick={() => void adder.accept([word], day.date)}
      >
        Ask again for {word}
      </button>
    </span>
  );
}

/** What an accept shows while it runs. Unlike a typed Submit it names the count and says walking away is safe, since it can run for hours. */
function AcceptInFlight({ count, elapsedMs }: { count: number; elapsedMs: number }) {
  return (
    <InFlight
      count={count}
      elapsedMs={elapsedMs}
      doing={
        <>
          sourcing readings for {count} {count === 1 ? "word" : "words"}, then rebuilding the
          Rhyme Index
        </>
      }
      leaving="It is safe to leave it: every word is written or recorded as deferred, and the paste is still here when it finishes."
    />
  );
}

/**
 * Day Answers the pasted list leaves out, each with our reading respelled.
 * Read-only and framed neutrally, since an omission is sometimes a wrong
 * reading of ours and sometimes only an omission. Respelled in the browser from
 * the evidence reply, because `DayWord` carries no pronunciation.
 */
function OmittedAnswersPile({ words }: { words: readonly OmittedAnswer[] }) {
  if (words.length === 0) return null;

  return (
    <section className="editor-list editor-paste-aside">
      <h3>
        On our list, not on theirs <span className="editor-muted">({words.length})</span>
      </h3>
      <p className="editor-paste-note">
        Answers the day serves that the pasted list leaves out, and how we read them. A
        rhyme list omits words for its own reasons — this is here to be read, not acted
        on.
      </p>
      <ul className="editor-paste-rows">
        {words.map((entry) => (
          <li key={entry.word}>
            <span className="editor-paste-word">{entry.word}</span>
            {entry.readings.map((reading, index) => (
              // Index-keyed: two readings of one word can respell alike. Safe,
              // since the row is rebuilt whole and never reordered.
              <span key={index} className="editor-muted">
                {reading.respelling}
                {/* The key only on a word with several readings, where which one lands is the point. */}
                {entry.readings.length > 1 && (
                  <>
                    {" — "}
                    <code className="editor-key">{reading.key ?? "unstressed"}</code>
                  </>
                )}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Words we read on some key other than the day's, shown respelled and
 * read-only: an add for a word that already reads would be a pronunciation
 * correction.
 */
function ReadsElsewherePile({ words }: { words: readonly ReadsElsewhereWord[] }) {
  if (words.length === 0) return null;

  return (
    <section className="editor-list">
      <h3>
        We read these differently <span className="editor-muted">({words.length})</span>
      </h3>
      <p className="editor-paste-note">
        On the list, and words we already read — just not onto this Rhyme Key. Changing a
        reading we hold is a pronunciation correction rather than an add, and is not done
        from here.
      </p>
      <ul className="editor-paste-rows">
        {words.map((entry) => (
          <li key={entry.word}>
            <span className="editor-paste-word">{entry.word}</span>
            {entry.readings.map((reading, index) => (
              <span key={index} className="editor-muted">
                {reading.respelling} — <code className="editor-key">{reading.key ?? "unstressed"}</code>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Names and non-words, shown with the rejection a player would receive. A name
 * the word list holds is being served today, so it is demoted; a word the list
 * lacks is already rejected, so it is dismissed and nothing is written, keeping
 * `data/demotions.txt` from becoming a log of third-party lists. Both are per
 * word, because the pile's name test is right about `algiers` and wrong about
 * `bill`.
 */
function DemotablePile({
  words,
  demoter,
  onDismiss,
}: {
  words: readonly DemotableWord[];
  demoter: Demoter;
  onDismiss: (word: string) => void;
}) {
  if (words.length === 0) return null;

  return (
    <section className="editor-list">
      <h3>
        Names and non-words <span className="editor-muted">({words.length})</span>
      </h3>
      <p className="editor-paste-note">
        Not words of the game, with the rejection a player would get. A name the word list
        still holds is demoted on every day, not just this one — that is the correction
        worth making. A word the list does not hold is already refused, so dismissing it
        writes nothing and only clears the row.
      </p>
      <ul className="editor-paste-rows">
        {words.map((entry) => (
          <li key={entry.word}>
            <span className="editor-paste-word">{entry.word}</span>
            <span className="editor-muted">{entry.reason}</span>
            {entry.writes ? (
              <DemoteChoice word={entry.word} demoter={demoter} />
            ) : (
              <button
                type="button"
                className="editor-demote-reason editor-paste-dismiss"
                title="Not in the word list, so the engine already rejects it. Clears the row; writes nothing."
                onClick={() => onDismiss(entry.word)}
              >
                Dismiss
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The demote gesture for one pasted name. The reason is chosen, as on the day
 * panel, and never defaulted. Disabled while any demotion is in flight, since
 * all append to one file.
 */
function DemoteChoice({ word, demoter }: { word: string; demoter: Demoter }) {
  // One sentence for the row rather than "Demoting…" on both buttons, which
  // would read as two writes going out for one click.
  if (demoter.writing === word) return <span className="editor-muted">Demoting…</span>;

  return (
    <span className="editor-paste-demote" role="group" aria-label={`Demote ${word}`}>
      {DEMOTION_REASONS.map((reason: DemotionReason) => (
        <button
          type="button"
          key={reason}
          className="editor-demote-reason"
          title={DEMOTION_TITLE[reason]}
          disabled={demoter.writing !== null}
          onClick={() => void demoter.demote(word, reason)}
        >
          {DEMOTION_LABEL[reason]}
        </button>
      ))}
    </span>
  );
}
