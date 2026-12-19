/**
 * A word the index already holds on another Rhyme Key, each reading shown with
 * the key it yields, and one click that records the editor's disagreement as a
 * Candidate. A reading with no stressed vowel yields no key and says so in
 * words, because a blank beside a key reads as a rendering fault. The queue is
 * write-only from here, so the screen says "this pass": a reload puts the button
 * back though the Candidate stands. With no Seed Word there is nothing to record
 * against, which gets a sentence rather than a missing button.
 */

import type { AddTarget, ReadsOnAnotherKeyOutcome } from "./addOutcome.ts";
import { disagreementKey, disagreementReport } from "./disagreement.ts";
import type { Disagreer } from "./useDisagreement.ts";

export function ReadsElsewhere({
  word,
  aim,
  disagreer,
}: {
  word: ReadsOnAnotherKeyOutcome;
  /** The aim the batch ran against: the Rhyme Key and the Seed Word behind it. */
  aim: AddTarget;
  disagreer: Disagreer;
}) {
  const { target } = aim;
  const seed = aim.seed ?? null;
  // Keyed on the word *and* the Seed Word: the same word against a different
  // Puzzle is a different claim, and the button has to still be offered for it.
  const recorded = seed !== null && disagreer.recorded.has(disagreementKey(word.word, seed));
  const recording = disagreer.recording === word.word;

  return (
    <>
      already reads, and not on <code>{target}</code> — so this is a pronunciation correction rather
      than an add, and nothing was written. Correcting a reading an upstream source gave is not
      something this tool does. The index holds it as{" "}
      <span className="editor-muted">
        {word.readings.map((reading, at) => (
          <span key={reading.phonemes.join(" ")}>
            {at > 0 && "  ·  "}
            {reading.phonemes.join(" ")} on{" "}
            {reading.key === null ? (
              <em>no key — the reading has no stressed vowel</em>
            ) : (
              <code>{reading.key}</code>
            )}
          </span>
        ))}
      </span>
      .{" "}
      {seed === null ? (
        <span className="editor-muted">
          This batch was aimed at <code>{target}</code> directly rather than at a Puzzle, so there is
          no Seed Word to record a disagreement against. Submit the word from a scheduled day to
          record one.
        </span>
      ) : recorded ? (
        <span className="editor-disagree-recorded">
          Recorded this pass — the word, {seed} and <code>{target}</code> are in the
          supplement-candidate queue for a judging pass to rule on.
        </span>
      ) : (
        <button
          type="button"
          className="editor-disagree"
          disabled={recording}
          onClick={() => {
            void disagreer.record(disagreementReport(word.word, word.readings, seed, target));
          }}
        >
          {recording ? "Recording…" : `It does rhyme with ${seed} — record that`}
        </button>
      )}
    </>
  );
}
