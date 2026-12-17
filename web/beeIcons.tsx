/**
 * The bee as icons (#331): the browser tab's, and the one a phone puts on its
 * home screen. Both are made at build time from the one drawing.
 */

import type { ReactNode } from "react";
import { Resvg } from "@resvg/resvg-js";
import { renderToStaticMarkup } from "react-dom/server";
import { BEE_FRAME, BeeDrawing, PLAIN_BEE_FRAME } from "./src/bee/Bee.tsx";
import { SKY } from "./src/palette.ts";

/**
 * The sizes a tab, a bookmark and a sharper screen's tab ask for.
 *
 * At 16 pixels each band is little more than a pixel wide, and where the edges
 * of the picture fall decides whether the three come out as bands or as a brown
 * smudge. This frame puts them on whole pixels. The sting is outside it.
 */
const TAB_ICONS = [
  { size: 16, frame: { x: -50, y: -105.5, width: 110, height: 110 } },
  { size: 32, frame: PLAIN_BEE_FRAME },
  { size: 48, frame: PLAIN_BEE_FRAME },
];

/** The size iOS asks for, and the share of it the bee fills. */
const HOME_SCREEN_SIZE = 180;
const HOME_SCREEN_FILL = 0.84;

/** The plain bee on nothing, as an ICO that holds one PNG for each size. */
export function renderTabIcon(): Buffer {
  return ico(
    TAB_ICONS.map(({ size, frame }) => ({
      size,
      png: squarePng(size, frame, 1, <BeeDrawing plain />),
    })),
  );
}

/**
 * The whole bee on the panel's blue. The ground has to be solid, because iOS
 * fills anything see-through with black. It rounds the corners itself.
 */
export function renderHomeScreenIcon(): Buffer {
  return squarePng(HOME_SCREEN_SIZE, BEE_FRAME, HOME_SCREEN_FILL, <BeeDrawing />, SKY);
}

/** A drawing in the middle of a square, its longer side filling `fill` of it. */
function squarePng(
  size: number,
  frame: { x: number; y: number; width: number; height: number },
  fill: number,
  drawing: ReactNode,
  ground?: string,
): Buffer {
  const side = Math.max(frame.width, frame.height) / fill;
  const x = frame.x + (frame.width - side) / 2;
  const y = frame.y + (frame.height - side) / 2;
  const svg = renderToStaticMarkup(
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox={`${x} ${y} ${side} ${side}`}
    >
      {drawing}
    </svg>,
  );
  return new Resvg(svg, { background: ground }).render().asPng();
}

/**
 * An ICO file: a header, sixteen bytes about each picture, then the pictures.
 * Browsers read PNGs inside one, so nothing has to be turned into a bitmap.
 */
function ico(pictures: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(1, 2); // an icon, not a cursor
  header.writeUInt16LE(pictures.length, 4);
  let start = header.length;
  pictures.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits a pixel
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(start, entry + 12);
    start += png.length;
  });
  return Buffer.concat([header, ...pictures.map(({ png }) => png)]);
}
