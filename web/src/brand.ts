/**
 * What the game calls itself to a player, and its premise. Deliberately not the
 * `rhyme-bee` slug, which is an identifier and must not move (AGENTS.md).
 * `index.html` and `editor.html` repeat the name, and `brand.test.ts` checks them.
 */

/** Gerund plus `Bee`, like spelling bee and quilting bee, which name an activity. */
export const GAME_NAME = "Rhyming Bee";

/** The premise, for somebody who may never have seen the game: the start gate and the shared Rank page both read it. */
export const PREMISE =
  "You get one word. Find the words that rhyme with it. Go by sound, not spelling.";
