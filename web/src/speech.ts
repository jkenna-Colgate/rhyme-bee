/**
 * Speak the Seed Word through the Web Speech API. A convenience only: TTS
 * cannot be trusted to say the pinned reading, so the respelling is the truth.
 * iOS Safari synthesises nothing unless the first `speak` of a visit runs
 * inside a user gesture, so the start tap calls it synchronously and every later
 * call rides on that unlock. Never move a call into an effect before the tap.
 */

/** True when the browser exposes the Web Speech API, so the shell can hide a dead button. */
export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/** Speak `text` now, cancelling anything mid-utterance so replay is immediate. */
export function speak(text: string): void {
  if (!speechSupported()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  // General American is the accent the game adjudicates in (ADR-0002).
  utterance.lang = "en-US";
  synth.speak(utterance);
}
