/**
 * What the front page gives to anything that links to it or files it away
 * (#331): the picture and tags behind a link preview, the browser tab's icon and
 * the phone's home screen icon.
 *
 * The tags are added here and not written into `index.html`, because a link
 * preview needs absolute addresses and only the build knows the host
 * (`vite.config.ts`). The icons come with them, so that each file is named once.
 * The shared Rank pages have tags of their own, in `sharePageRenderer.ts`.
 *
 * ## The description
 *
 * The shared Rank pages leave `og:description` out, so that nothing stands
 * beside the badge but the Rank. This page has one, and it is the game's
 * premise. A link to the front page is not an award: it goes to somebody who may
 * never have heard of the game, and the premise is the sentence written for
 * them.
 *
 * ## The file names
 *
 * They are fixed, because browsers ask for `/favicon.ico` by that name and a
 * preview already sent points at the card by its own. `_headers` has a rule for
 * each, so that a new drawing is fetched.
 */

import type { HtmlTagDescriptor, Plugin } from "vite";
import { renderHomeScreenIcon, renderTabIcon } from "./beeIcons.tsx";
import {
  CARD_ALT,
  CARD_HEIGHT,
  CARD_WIDTH,
  renderFrontPageCard,
} from "./frontPageCard.tsx";
import { GAME_NAME, PREMISE } from "./src/brand.ts";

const CARD_FILE = "link-preview.png";
const TAB_ICON_FILE = "favicon.ico";
const HOME_SCREEN_ICON_FILE = "apple-touch-icon.png";

export function frontPagePlugin(origin: string): Plugin {
  return {
    name: "rhyme-bee-front-page",
    apply: "build",
    transformIndexHtml: () => frontPageTags(origin),
    generateBundle() {
      for (const [fileName, source] of [
        [CARD_FILE, renderFrontPageCard()],
        [TAB_ICON_FILE, renderTabIcon()],
        [HOME_SCREEN_ICON_FILE, renderHomeScreenIcon()],
      ] as const) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
  };
}

function frontPageTags(origin: string): HtmlTagDescriptor[] {
  const link = (attrs: Record<string, string>) => ({ tag: "link", attrs });
  const meta = (attrs: Record<string, string>) => ({ tag: "meta", attrs });
  const property = (name: string, content: string) => meta({ property: name, content });
  const page = new URL("/", origin).href;

  return [
    link({ rel: "icon", href: `/${TAB_ICON_FILE}`, sizes: "16x16 32x32 48x48" }),
    link({ rel: "apple-touch-icon", href: `/${HOME_SCREEN_ICON_FILE}` }),
    property("og:type", "website"),
    property("og:title", GAME_NAME),
    property("og:description", PREMISE),
    property("og:image", new URL(CARD_FILE, page).href),
    property("og:image:width", String(CARD_WIDTH)),
    property("og:image:height", String(CARD_HEIGHT)),
    property("og:image:alt", CARD_ALT),
    property("og:url", page),
    // For the destinations that would otherwise show a thumbnail beside the text.
    meta({ name: "twitter:card", content: "summary_large_image" }),
  ].map((tag) => ({ ...tag, injectTo: "head" as const }));
}
