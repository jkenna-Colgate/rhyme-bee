/**
 * The landing page behind a shared Rank, with its Open Graph card. It names no
 * Seed Word, date, Score or Answer: a recipient may mean to play today, and
 * Apple caches previews on URLs that never change, so anything dated would stay
 * wrong. There is no `og:description`, so the card reads as the badge alone.
 *
 * It stands alone, with one `<style>` block, so it cannot break when the
 * shell's CSS changes; the colours are copied from `styles.css`.
 */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { escapeMarkup } from "./escapeMarkup.ts";
import type { PageFonts } from "./servedFonts.ts";
import type { ShareTarget } from "../src/share/shareTargets.ts";
import { Bee } from "../src/bee/Bee.tsx";
import { GAME_NAME, PREMISE } from "../src/brand.ts";

const PLAY_LABEL = `Play ${GAME_NAME}`;

/** Every Rank's page is this page; only the badge and the head differ, so renaming a Rank is a rebuild. */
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
      /* Square, which cuts off the empty sides of the link card's picture. */
      img {
        flex: none;
        width: 20rem;
        max-width: 100%;
        aspect-ratio: 1;
        object-fit: cover;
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
