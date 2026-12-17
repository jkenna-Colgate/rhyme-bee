/**
 * The landing page behind a shared Rank, as HTML (#196, #203).
 *
 * A shared Rank is a URL, and a URL that unfurls into a card is a page with
 * Open Graph metadata in its head. This module is where every fact about that
 * card lives: what the title claims, which image the scraper fetches, and what
 * the page deliberately does not say. One place, because a card that says the
 * wrong thing is only discovered in somebody else's message thread.
 *
 * ## Timeless on purpose
 *
 * The page names no Seed Word, no date, no Score and no Answer. Two reasons,
 * and both are load-bearing:
 *
 * - A recipient may well intend to play today's Daily Puzzle themselves. A
 *   landing page that mentioned the day would spoil the game for the person the
 *   sender was trying to interest in it.
 * - Apple caches link previews aggressively and the URLs here never change, so
 *   a page that referred to a day would be wrong the day after and would stay
 *   wrong. Nothing on it can go stale because nothing on it is dated.
 *
 * ## No description
 *
 * There is no `og:description`, and its absence is a decision rather than an
 * oversight: the intended card is the badge, the title and the host beneath,
 * and a description would push a paragraph of prose into a graphic that is
 * meant to read as a trophy.
 *
 * ## The game's look, with no shared stylesheet
 *
 * The page looks like the game (#329), and is still standalone: one `<style>`
 * block and no bundle. It is served to a recipient who has never played and may
 * never load the game, and it cannot break when the shell's CSS is next
 * reworked. The colours are therefore written out again here, and `styles.css`
 * is where they come from.
 *
 * It shares two things. One is the font files, whose hashed addresses the build
 * passes in (`servedFonts.ts`). They are small, and a recipient who goes on to
 * play already has them. The other is the bee, which is drawn in one place
 * (`src/bee/Bee.tsx`) and written into the page here.
 */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { escapeMarkup } from "./escapeMarkup.ts";
import type { PageFonts } from "./servedFonts.ts";
import type { ShareTarget } from "./src/share/shareTargets.ts";
import { Bee } from "./src/bee/Bee.tsx";
import { GAME_NAME, PREMISE } from "./src/brand.ts";

/** The call into the game. The front page is the whole of the way in. */
const PLAY_LABEL = `Play ${GAME_NAME}`;

/**
 * One landing page, for one Rank.
 *
 * Every page on the ladder is this page. What differs between them is the badge
 * shown and the metadata in the head — there is no per-Rank copy, no ramp and
 * nothing else that varies, which is what makes renaming a Rank a rebuild
 * rather than an edit.
 */
export function renderSharePage(target: ShareTarget, fonts: PageFonts): string {
  const title = escapeMarkup(target.title);
  const label = escapeMarkup(target.label);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    <link rel="canonical" href="${escapeMarkup(target.url)}" />

    <!-- The card. Absolute URLs throughout: a scraper resolves nothing.
         There is deliberately no og:description, and no og:site_name either —
         the host reads underneath the card on its own, and naming the site
         would only replace it with the same words. -->
    <meta property="og:type" content="website" />
    <meta property="og:title" content="${title}" />
    <meta property="og:image" content="${escapeMarkup(target.badgeUrl)}" />
    <meta property="og:image:alt" content="${label}" />
    <meta property="og:url" content="${escapeMarkup(target.url)}" />
    <!-- iMessage reads the Open Graph tags above and ignores this one. It is
         here for the destinations that would otherwise fall back to a thumbnail
         beside a line of text, which is the one shape this card must not take. -->
    <meta name="twitter:card" content="summary_large_image" />

    <style>
      @font-face {
        font-family: "Caprasimo";
        font-display: swap;
        src: url("${escapeMarkup(fonts.title)}") format("woff2");
      }
      @font-face {
        font-family: "Old Standard TT";
        font-display: swap;
        src: url("${escapeMarkup(fonts.text)}") format("woff2");
      }
      :root { color-scheme: light; }
      * { box-sizing: border-box; }
      body {
        width: min(100% - 40px, 980px);
        margin: 0 auto;
        padding: 1.5rem 0 3rem;
        background: #ffffff;
        color: #14263a;
        font: 1.25rem/1.4 "Old Standard TT", "Times New Roman", serif;
        -webkit-text-size-adjust: 100%;
        text-size-adjust: 100%;
      }
      h1 {
        margin: 0;
        padding-bottom: 0.5rem;
        border-bottom: 4px double;
        font: 400 clamp(2rem, 7vw, 3.2rem)/1.1 "Caprasimo", "Old Standard TT", serif;
      }
      h1 svg { width: 1.25em; margin-right: 0.16em; vertical-align: -0.1em; }
      main {
        display: flex;
        align-items: center;
        gap: 1.25rem 3rem;
        margin-top: 1.5rem;
        padding: 2rem 1.75rem;
        background: #cfe4ee;
      }
      /* The badge is drawn for a link card, as a seal on a wide card of its own
         colour. Here the seal is wanted without the card, so the picture is cut
         to the seal's outer ring. */
      img {
        flex: none;
        width: 20rem;
        max-width: 100%;
        aspect-ratio: 1;
        object-fit: cover;
        clip-path: circle(46.8%);
      }
      p { margin: 0 0 1.5rem; max-width: 26rem; }
      a {
        display: inline-block;
        padding: 0.7rem 2rem;
        background: #14263a;
        color: #ffffff;
        font-size: 1.3rem;
        text-decoration: none;
      }
      a:hover { text-decoration: underline; text-underline-offset: 4px; }
      a:focus-visible { outline: 3px solid #14263a; outline-offset: 3px; }
      @media (max-width: 759px) {
        body { padding-top: 0.9rem; }
        main {
          flex-direction: column;
          align-items: flex-start;
          margin: 0.75rem -20px 0;
          padding: 1.6rem 20px 1.9rem;
        }
        img { width: 18rem; margin-left: -0.5rem; }
      }
    </style>
  </head>
  <body>
    <h1>${renderToStaticMarkup(createElement(Bee))}${escapeMarkup(GAME_NAME)}</h1>
    <main>
      <img src="${escapeMarkup(target.badgePath)}" alt="${label}" />
      <div>
        <p>${escapeMarkup(PREMISE)}</p>
        <a href="/">${escapeMarkup(PLAY_LABEL)}</a>
      </div>
    </main>
  </body>
</html>
`;
}
