/**
 * The build writes these files and the browser links to them, so neither spells a
 * path itself: a drift would typecheck, pass the suite and fail in somebody's
 * message thread.
 */

import type { LadderRank } from "../../../src/scoring.ts";
import { GAME_NAME } from "../brand.ts";

const SHARE_DIR = "share";

export const SHARE_PAGE_SUFFIX = ".html";

export const SHARE_PATH_PREFIX = `/${SHARE_DIR}/`;

export interface ShareTarget {
  slug: string;
  label: string;
  title: string;
  pageFile: string;
  badgeFile: string;
  pagePath: string;
  badgePath: string;
  url: string;
  /** Absolute, which Open Graph metadata requires. */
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

/** Never throws and never skips a Rank, since a Rank a player can reach must be shareable. */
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

export function shareTargetFor(
  ladder: LadderRank[],
  origin: string,
  label: string,
): ShareTarget | undefined {
  return shareTargets(ladder, origin).find((target) => target.label === label);
}
