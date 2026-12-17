/**
 * The front page's link preview, as a 1200x630 picture (#331): the title, the
 * bee with a dotted trail coming from its nib, and one line about the game.
 *
 * It names no Seed Word, no date and nothing else that changes, because the
 * apps that show a link keep its picture for a long time.
 *
 * Made once, at build time, like the Rank badges (`badgeRenderer.ts`). The art
 * is judged by opening the picture.
 */

import { Resvg } from "@resvg/resvg-js";
import { renderToStaticMarkup } from "react-dom/server";
import { RASTER_FONT_FILES } from "./servedFonts.ts";
import { BeeDrawing, NIB_TIP } from "./src/bee/Bee.tsx";
import { GAME_NAME } from "./src/brand.ts";
import { INK, SKY } from "./src/palette.ts";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

/** The line on the card, broken where the card breaks it. */
const LINES = ["How many rhymes can", "you find for one word?"] as const;

/** The picture in words, for somebody who hears the preview instead. */
export const CARD_ALT = `${GAME_NAME}. ${LINES.join(" ")}`;

/** Where the bee flies on the card: its place, its tilt in degrees, its size. */
const BEE = { x: 1052, y: 486, tilt: -10, scale: 2.2 };

/** Only the game's faces, so the card is the same on every machine that builds it. */
const font = { fontFiles: RASTER_FONT_FILES, loadSystemFonts: false };

/** Where a point of the bee's own drawing lands on the card. */
function onCard(point: { x: number; y: number }): { x: number; y: number } {
  const tilt = (BEE.tilt * Math.PI) / 180;
  return {
    x: BEE.x + BEE.scale * (point.x * Math.cos(tilt) - point.y * Math.sin(tilt)),
    y: BEE.y + BEE.scale * (point.x * Math.sin(tilt) + point.y * Math.cos(tilt)),
  };
}

/** Down from the nib, once round a loop, and away off the bottom of the card. */
function trail(): string {
  const nib = onCard(NIB_TIP);
  return (
    `M${nib.x.toFixed(1)} ${nib.y.toFixed(1)}` +
    "C822 466 890 585 812 585" +
    "C780 585 754 563 754 533S774 485 795 485S835 505 835 535S812 585 772 585" +
    "C722 585 690 600 640 650"
  );
}

function Card() {
  const [first, second] = LINES;
  const [rhyming, bee] = GAME_NAME.split(" ");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={CARD_WIDTH}
      height={CARD_HEIGHT}
      viewBox={`0 0 ${CARD_WIDTH} ${CARD_HEIGHT}`}
    >
      <rect width={CARD_WIDTH} height={CARD_HEIGHT} fill={SKY} />
      <g fill={INK} fontFamily="Caprasimo" fontSize="174" letterSpacing="-1.7">
        <text x="72" y="236">{rhyming}</text>
        <text x="72" y="401">{bee}</text>
      </g>
      <g fill={INK} fontFamily="Old Standard TT" fontSize="56">
        <text x="72" y="499">{first}</text>
        <text x="72" y="566">{second}</text>
      </g>
      {/* Round dots: dashes of no length with round ends. The first one stands a
          little off the nib, so that the point of it stays sharp. */}
      <path
        d={trail()}
        fill="none"
        stroke={INK}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray="0 20"
        strokeDashoffset="8"
      />
      <g transform={`translate(${BEE.x} ${BEE.y}) rotate(${BEE.tilt}) scale(${BEE.scale})`}>
        <BeeDrawing legs="flying" />
      </g>
    </svg>
  );
}

/** The card, as PNG bytes. */
export function renderFrontPageCard(): Buffer {
  return new Resvg(renderToStaticMarkup(<Card />), { font }).render().asPng();
}
