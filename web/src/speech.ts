/**
 * Speak the Seed Word through the Web Speech API. A convenience only: TTS
 * cannot be trusted to say the pinned reading, so the respelling is the truth.
 * iOS Safari synthesises nothing unless the first `speak` of a visit runs
 * inside a user gesture, so the start tap calls it synchronously and every later
 * call rides on that unlock. Never move a call into an effect before the tap.
 */

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speak(text: string): void {
  if (!speechSupported()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  // General American is the accent the game adjudicates in (ADR-0002).
  utterance.lang = "en-US";
  synth.speak(utterance);
}
