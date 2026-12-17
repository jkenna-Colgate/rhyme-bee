/**
 * What the game calls itself to a player, and the sentence that says what it is
 * (`PREMISE`, below). The name is one constant, so the wordmark cannot differ
 * between the heading above the board and anything generated from it (#199).
 *
 * It is deliberately *not* the `rhyme-bee` slug, which names the package, the
 * repository, the R2 bucket, the deployed Worker and every `localStorage` key.
 * The slug is an identifier and moving it would discard live players'
 * in-progress Sessions in exchange for a string no player ever sees; this is a
 * correction to the wordmark alone. The two do not track each other, and the
 * note in `AGENTS.md` says so, so nobody later reconciles them.
 *
 * `index.html` and `editor.html` cannot import this — they are static documents
 * — so they repeat the string with a comment pointing here, and
 * `__tests__/brand.test.ts` reads their titles back to keep the repetition
 * honest.
 */

/**
 * The wordmark. Gerund plus `Bee`, like quilting bee, husking bee and spelling
 * bee: the `-bee` compound names an activity and the gathering around it, and
 * the bare noun adjunct "Rhyme Bee" sat off that pattern — good English, but
 * reading as a clipped modern coinage rather than a member of the tradition.
 */
export const GAME_NAME = "Rhyming Bee";

/**
 * The game's premise: what it is and how it is played, for somebody who may
 * never have seen it.
 *
 * The start gate and the shared Rank page both read it, so a person who follows
 * a shared link is told the same thing twice and not two different things
 * (#330). They used to be worded separately, one for a player about to start and
 * one for a stranger, and one plain sentence turned out to serve both.
 */
export const PREMISE =
  "You get one word. Find the words that rhyme with it. Go by sound, not spelling.";
