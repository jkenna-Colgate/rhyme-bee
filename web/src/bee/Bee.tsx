/**
 * The bee (#331). This is the only drawing of it: the title, the shared Rank
 * page, the Rank badges, the link preview card and the icons are all made from
 * here.
 *
 * It faces right. Its units are about a pixel each at 140 wide, `0,0` is the
 * ground midway between its standing feet, and y is negative above the ground.
 * The shapes carry no ids, so any number of bees can share a page, and the
 * colours are plain values, because the build's rasteriser knows no CSS
 * variables.
 *
 * The parts that move are groups with a class each:
 *
 * - `bee__wing`, twice. A wing is drawn from its own root at `0,0`, so rotating
 *   or scaling the group beats the wing about that root.
 * - `bee__legs--standing` and `bee__legs--flying`. Both are always there, and
 *   `legs` picks the one that shows.
 * - `bee__nib`, whose tip is at `NIB_TIP`.
 */

import type { ReactNode } from "react";
import { INK, PAPER, YOLK } from "../palette.ts";

/** Reaching down to stand on something, or swept back in flight. */
export type BeeLegs = "standing" | "flying";

/** The tip of the nib, in the drawing's units. A trail starts here. */
export const NIB_TIP = { x: -74.5, y: -32.6 };

/** The space the whole bee fills, in the drawing's units, wings at rest. */
export const BEE_FRAME = { x: -78, y: -103, width: 140, height: 106 };

/** The same for the plain bee, which has no nib to make room for. */
export const PLAIN_BEE_FRAME = { x: -64, y: -103, width: 126, height: 106 };

/** The bee as a picture of its own. It is decoration, so it has no name to read out. */
export function Bee({ legs, className }: { legs?: BeeLegs; className?: string }) {
  const { x, y, width, height } = BEE_FRAME;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      viewBox={`${x} ${y} ${width} ${height}`}
      aria-hidden="true"
    >
      <BeeDrawing legs={legs} />
    </svg>
  );
}

/**
 * The bee's shapes alone, for setting into a larger picture.
 *
 * The plain bee is for a browser tab. The ruff and the nib cannot be made out
 * that small, so they are left off, and a sting stands where the nib was.
 */
export function BeeDrawing({
  legs = "standing",
  plain = false,
}: {
  legs?: BeeLegs;
  plain?: boolean;
}) {
  return (
    <g className="bee" stroke={INK} strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round">
      <Wing x={-13} y={-58} turn={-22}>
        <path d="M0 0C-18 -15 -19 -43 0 -43S18 -15 0 0Z" />
      </Wing>
      <Wing x={5} y={-59} turn={15}>
        <path d="M0 0C-17 -14.4 -18 -41 0 -41S17 -14.4 0 0Z" />
      </Wing>

      <Legs pose="standing" worn={legs}>
        <path d="M-13 -17Q-13 -8 -8.5 -2.3" />
        <path d="M1 -14L0 -2.3" />
        <path d="M14 -17Q14 -8 8.5 -2.3" />
      </Legs>
      <Legs pose="flying" worn={legs}>
        <path d="M-16 -16Q-17 -7 -24 -5" />
        <path d="M0 -13Q0 -4 -7 -1" />
        <path d="M15 -15Q17 -6 10 -2" />
      </Legs>

      {plain ? <Sting /> : <Nib />}

      {/* The feelers, behind the head. */}
      <path d="M32 -62Q32 -79 43 -84M41 -62Q45 -78 57 -78" fill="none" />

      <ellipse cx="-8" cy="-38" rx="43.2" ry="27.2" fill={YOLK} stroke="none" />
      {/* The three bands. Each one's ends follow the edge of the body. */}
      <g fill={INK} stroke="none">
        <path d="M-34.6 -59.4Q-39.1 -38 -34.6 -16.6A43.2 27.2 0 0 0 -24 -12.7Q-30.3 -38 -24 -63.3A43.2 27.2 0 0 0 -34.6 -59.4Z" />
        <path d="M-14.3 -64.9Q-21.4 -38 -14.3 -11.1A43.2 27.2 0 0 0 -4.6 -10.9Q-11.7 -38 -4.6 -65.1A43.2 27.2 0 0 0 -14.3 -64.9Z" />
        <path d="M4.5 -64Q-2.2 -38 4.5 -12A43.2 27.2 0 0 0 13.6 -14.4Q8.1 -38 13.6 -61.6A43.2 27.2 0 0 0 4.5 -64Z" />
      </g>
      <ellipse cx="-8" cy="-38" rx="43.2" ry="27.2" fill="none" />

      {!plain && <Ruff />}

      <circle cx="37" cy="-41" r="20.7" fill={YOLK} />
      <ellipse cx="44" cy="-44" rx="4.2" ry="4.6" fill={INK} stroke="none" />
      <path d="M40 -32.5Q45.5 -28 50 -33.5" fill="none" strokeWidth="3.4" />
    </g>
  );
}

/** The outer group puts the wing on the bee. The inner one is free to move. */
function Wing(props: { x: number; y: number; turn: number; children: ReactNode }) {
  return (
    <g transform={`translate(${props.x} ${props.y}) rotate(${props.turn})`}>
      <g className="bee__wing" fill={PAPER} strokeWidth="4.6">
        {props.children}
      </g>
    </g>
  );
}

function Legs(props: {
  pose: BeeLegs;
  worn: BeeLegs;
  children: ReactNode;
}) {
  return (
    <g
      className={`bee__legs bee__legs--${props.pose}`}
      fill="none"
      strokeWidth="4.6"
      display={props.pose === props.worn ? undefined : "none"}
    >
      {props.children}
    </g>
  );
}

/** A pen nib for a sting, drawn from its tip so that `NIB_TIP` cannot be wrong. */
function Nib() {
  return (
    <g
      className="bee__nib"
      transform={`translate(${NIB_TIP.x} ${NIB_TIP.y}) rotate(-10)`}
      fill={PAPER}
      strokeWidth="3.4"
    >
      <path d="M0 0C10 -3.4 12.4 -10 18 -10H33V10H18C12.4 10 10 3.4 0 0Z" />
      <path d="M3.1 0H15.5" strokeWidth="1.8" />
      <circle cx="15.5" cy="0" r="2.4" fill={INK} stroke="none" />
    </g>
  );
}

function Sting() {
  return <path className="bee__sting" d="M-48 -42L-61 -35.5L-48 -31Z" fill={INK} strokeWidth="3" />;
}

/** The Bard's ruff. It lies over the third band, and the head lies over it. */
function Ruff() {
  return (
    <g className="bee__ruff" fill={PAPER} strokeWidth="2.3">
      <ellipse cx="23.5" cy="-40" rx="17" ry="27" transform="rotate(6 23.5 -40)" strokeWidth="4" />
      <path d="M25.3 -18L22.7 -13.1M17 -25L10.8 -20.1M12.3 -34.7L6.6 -33.3M11.9 -45.5L7.3 -46.3M15.9 -55.5L12.1 -58.2M23.7 -63L21.7 -66.3" />
    </g>
  );
}
