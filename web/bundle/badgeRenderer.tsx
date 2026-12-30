/**
 * The Rank badge: a daisy with the Rank name in its centre and the bee landed on
 * it, as the 1200x630 picture on a shared Rank's link card. Made at build time,
 * one per Rank, and judged by opening the pictures.
 *
 * Every badge is the same but for the name. It shows no Score, and nothing
 * shaped like a meter, such as an arc or a partly filled ring, because that
 * would give back the percentage the Rank stands in for.
 */

import { Resvg } from "@resvg/resvg-js";
import { renderToStaticMarkup } from "react-dom/server";
import { RASTER_FONT_FILES } from "./servedFonts.ts";
import { BeeDrawing } from "../src/bee/Bee.tsx";
import { INK, PAPER, SKY, YOLK } from "../src/palette.ts";

const WIDTH = 1200;
const HEIGHT = 630;

/** The flower's yellow centre, which the name is set in. `rule` is the radius of the thin line inside its rim. */
export const CENTRE = { x: 592, y: 328, radius: 208, rule: 195 };

/** One white shape: round tips at `tip`, the gaps between them reaching in to `valley`. */
const PETALS = { count: 26, valley: 244, tip: 290 };

/** Landed on the petals at top right, the nib reaching the centre's rim. */
const BEE = { x: 784, y: 176, tilt: -8, scale: 1.5 };

/** Every line of the name lies within `radius` of the centre, and the lines stand no taller than `height`. */
const NAME = { radius: CENTRE.radius - 30, height: CENTRE.radius * 1.05, maxSize: 124 };

const LINE_HEIGHT = 1.02;

/** How far below a line's middle its baseline sits, as a share of the size. */
const BASELINE_DROP = 0.32;

/** The size a line is measured at, then scaled from. */
const NOMINAL_SIZE = 100;

/** Only the game's faces, so the badges come out the same on every machine that builds them. */
const font = { fontFiles: RASTER_FONT_FILES, loadSystemFonts: false };

/** A point `radius` out from the centre, `degrees` clockwise from straight up. */
function polar(radius: number, degrees: number): string {
  const turn = ((degrees - 90) * Math.PI) / 180;
  const round = (value: number) => +value.toFixed(2);
  return `${round(CENTRE.x + radius * Math.cos(turn))} ${round(CENTRE.y + radius * Math.sin(turn))}`;
}

function Petals() {
  const { count, valley, tip } = PETALS;
  const step = 360 / count;
  const half = step / 2;
  const shoulder = (valley + tip) / 2;
  let outline = `M${polar(valley, -half)}`;
  let veins = "";
  for (let petal = 0; petal < count; petal++) {
    const middle = petal * step;
    outline +=
      ` C${polar(shoulder, middle - half * 0.95)} ${polar(tip, middle - half * 0.75)} ${polar(tip, middle)}` +
      ` C${polar(tip, middle + half * 0.75)} ${polar(shoulder, middle + half * 0.95)} ${polar(valley, middle + half)}`;
    veins += ` M${polar(valley, middle + half)} L${polar(CENTRE.radius, middle + half)}`;
  }
  return (
    <g stroke={INK} strokeLinejoin="round" strokeLinecap="round">
      <path fill={PAPER} strokeWidth="6" d={`${outline}Z`} />
      <path fill="none" strokeWidth="4" d={veins.trim()} />
    </g>
  );
}

function Name({ lines, size }: { lines: string[]; size: number }) {
  const firstLine = (-(lines.length - 1) / 2) * LINE_HEIGHT * size + BASELINE_DROP * size;
  return (
    <text
      x={CENTRE.x}
      y={CENTRE.y}
      textAnchor="middle"
      fill={INK}
      stroke={INK}
      strokeWidth="1.5"
      strokeLinejoin="round"
      fontFamily="Old Standard TT"
      fontWeight="700"
      fontSize={size}
    >
      {lines.map((line, index) => (
        <tspan key={index} x={CENTRE.x} dy={(index === 0 ? firstLine : LINE_HEIGHT * size).toFixed(2)}>
          {line}
        </tspan>
      ))}
    </text>
  );
}

function Badge({ lines, size }: { lines: string[]; size: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width={WIDTH} height={HEIGHT} viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
      <rect width={WIDTH} height={HEIGHT} fill={SKY} />
      <Petals />
      <circle cx={CENTRE.x} cy={CENTRE.y} r={CENTRE.radius} fill={YOLK} stroke={INK} strokeWidth="7" />
      <circle cx={CENTRE.x} cy={CENTRE.y} r={CENTRE.rule} fill="none" stroke={INK} strokeWidth="2.5" />
      <Name lines={lines} size={size} />
      <g transform={`translate(${BEE.x} ${BEE.y}) rotate(${BEE.tilt}) scale(${BEE.scale})`}>
        <BeeDrawing legs="standing" />
      </g>
    </svg>
  );
}

/** One line, or for a name of two or more words, the split that leaves the longer line shortest. */
function layouts(label: string): string[][] {
  const words = label.split(/\s+/).filter((word) => word.length > 0);
  if (words.length < 2) return [[label]];

  const longer = (at: number) =>
    Math.max(words.slice(0, at).join(" ").length, words.slice(at).join(" ").length);
  let best = 1;
  for (let at = 2; at < words.length; at++) {
    if (longer(at) < longer(best)) best = at;
  }
  return [[label], [words.slice(0, best).join(" "), words.slice(best).join(" ")]];
}

/** The ink of one line set alone at the nominal size, measured by the rasteriser. */
function measure(label: string, line: string) {
  const box = new Resvg(
    renderToStaticMarkup(
      <svg xmlns="http://www.w3.org/2000/svg" width="4000" height="2000">
        <Name lines={[line]} size={NOMINAL_SIZE} />
      </svg>,
    ),
    { font },
  ).getBBox();
  if (box === undefined) {
    throw new Error(
      `The Rank ${JSON.stringify(label)} sets no ink, so its badge would have no name on it. ` +
        "A Rank a player can reach must be shareable.",
    );
  }
  return box;
}

/** The largest size at which the lines fit the name's circle, up to the cap. */
function fittedSize(label: string, lines: string[]): number {
  const spread = (index: number) => (index - (lines.length - 1) / 2) * LINE_HEIGHT * NOMINAL_SIZE;
  const boxes = lines.map((line, index) => {
    const box = measure(label, line);
    const top = box.y - CENTRE.y + spread(index);
    return { top, bottom: top + box.height, halfWidth: box.width / 2 };
  });
  const reach = Math.max(
    ...boxes.map((box) => Math.hypot(box.halfWidth, Math.max(Math.abs(box.top), Math.abs(box.bottom)))),
  );
  const height =
    Math.max(...boxes.map((box) => box.bottom)) - Math.min(...boxes.map((box) => box.top));
  const scale = Math.min(NAME.radius / reach, NAME.height / height);
  return Math.min(NAME.maxSize, Math.floor(NOMINAL_SIZE * scale));
}

/** One badge, as PNG bytes. */
export function renderBadge(label: string): Buffer {
  let chosen = [label];
  let size = 0;
  for (const lines of layouts(label)) {
    const fit = fittedSize(label, lines);
    if (fit > size) {
      size = fit;
      chosen = lines;
    }
  }
  return new Resvg(renderToStaticMarkup(<Badge lines={chosen} size={size} />), { font })
    .render()
    .asPng();
}
