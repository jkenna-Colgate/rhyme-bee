/**
 * One share target per Rank: the projection both the build (which writes the
 * files) and the browser (which links to them) read, so neither spells a path
 * itself. A drift would typecheck, pass the suite and fail in somebody's message
 * thread. The origin and the ladder are arguments; a test forbids hostname
 * literals here.
 */

import type { LadderRank } from "../../../src/scoring.ts";
import { GAME_NAME } from "../brand.ts";

/** Where the generated pages and badges live, under the build output root. */
const SHARE_DIR = "share";

/** For the Worker, which falls a missing page through to the front page but never a missing badge. */
export const SHARE_PAGE_SUFFIX = ".html";

/** For the Worker, to recognise a page no build wrote, such as a renamed Rank's. */
export const SHARE_PATH_PREFIX = `/${SHARE_DIR}/`;

/** The leading slash is added here, once, between `pageFile` and `pagePath`. */
export interface ShareTarget {
  /** The Rank's identifier in a URL — unique across the ladder, and URL-safe. */
  slug: string;
  /** The label, passed through exactly as the ladder spells it. */
  label: string;
  /** The claim the card makes, and the only place the Rank is stated in words. */
  title: string;
  /** The landing page, relative to the build output root. */
  pageFile: string;
  /** The badge image, relative to the build output root. */
  badgeFile: string;
  /** The landing page as the browser requests it. */
  pagePath: string;
  /** The badge as a scraper requests it. */
  badgePath: string;
  /** The absolute landing-page URL: the one string the composer receives. */
  url: string;
  /** The absolute badge URL, which is the form Open Graph metadata requires. */
  badgeUrl: string;
}

/** Apostrophes are dropped rather than hyphenated, so a possessive reads as one word. */
function slugify(label: string): string {
  return label
    .normalize("NFKD")
    // Strip the combining marks NFKD just split off, so `Trouvère` slugs as
    // `trouvere` rather than losing the whole syllable to the separator rule.
    .replace(/[̀-ͯ]/g, "")
    .replace(/['‘’]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Total: never throws and never skips a Rank, since a Rank a player can reach
 * must be shareable. An empty slug falls back to its position, and a taken one
 * is suffixed.
 */
export function shareTargets(ladder: LadderRank[], origin: string): ShareTarget[] {
  const root = origin.replace(/\/+$/, "");
  const taken = new Set<string>();

  return ladder.map((rank, index) => {
    const base = slugify(rank.label) || `rank-${index + 1}`;
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    taken.add(slug);

    const pageFile = `${SHARE_DIR}/${slug}${SHARE_PAGE_SUFFIX}`;
    const badgeFile = `${SHARE_DIR}/${slug}.png`;

    return {
      slug,
      label: rank.label,
      title: `I got ${rank.label} in ${GAME_NAME}`,
      pageFile,
      badgeFile,
      pagePath: `/${pageFile}`,
      badgePath: `/${badgeFile}`,
      url: `${root}/${pageFile}`,
      badgeUrl: `${root}/${badgeFile}`,
    };
  });
}

/**
 * Keyed by label, which is what the badge and the card's title show; a repeated
 * label takes the first target. `undefined` is a Rank the build wrote nothing for.
 */
export function shareTargetFor(
  ladder: LadderRank[],
  origin: string,
  label: string,
): ShareTarget | undefined {
  return shareTargets(ladder, origin).find((target) => target.label === label);
}
