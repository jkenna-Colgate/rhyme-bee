/**
 * Adds the front page's link preview tags and icons at build time, because a
 * preview needs absolute addresses and only the build knows the host. Unlike
 * the shared Rank pages it carries an `og:description`: a link to the front page
 * goes to someone who may never have heard of the game.
 *
 * The file names are fixed, because browsers ask for `/favicon.ico` by name and a
 * preview already sent points at the card by its own; `_headers` has a rule for each.
 */

import type { HtmlTagDescriptor, Plugin } from "vite";
import { renderHomeScreenIcon, renderTabIcon } from "./beeIcons.tsx";
import {
  CARD_ALT,
  CARD_HEIGHT,
  CARD_WIDTH,
  renderFrontPageCard,
} from "./frontPageCard.tsx";
import { GAME_NAME, PREMISE } from "../src/brand.ts";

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
