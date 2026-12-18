import { clamp, type Point, smooth, type Track } from "./track.ts";

/** All a drawing needs of a flight: the line the pen travels, and how far along it the pen has got at each moment. */
export interface PenLine {
  track: Track;
  /** When the pen stops. */
  durationMs: number;
  alongAt(ms: number): number;
}

export interface Drawing<Spot> {
  /** When the last of it has gone. */
  endsMs: number;
  at(ms: number): Spot[];
}

function whenAlong(line: PenLine, distance: number): number {
  let low = 0;
  let high = line.durationMs;
  for (let i = 0; i < 32; i++) {
    const middle = (low + high) / 2;
    if (line.alongAt(middle) < distance) low = middle;
    else high = middle;
  }
  return high;
}

export interface TrailDot extends Point {
  opacity: number;
}

const DOTS_CATCH_UP_MS = 700;

/** Once the pen stops, the dots catch up with it. */
export function dotted(line: PenLine, { gap, tail, fading }: { gap: number; tail: number; fading: number }): Drawing<TrailDot> {
  return {
    endsMs: line.durationMs + DOTS_CATCH_UP_MS,
    at(ms) {
      const penAlong = line.alongAt(ms);
      const caughtUp = clamp((ms - line.durationMs) / DOTS_CATCH_UP_MS, 0, 1);
      const from = penAlong - tail + (tail + 60) * smooth(caughtUp);
      const dots: TrailDot[] = [];
      for (let along = 0; along < penAlong - 4; along += gap) {
        const opacity = clamp((along - from) / fading, 0, 1) * (1 - 0.4 * caughtUp);
        if (opacity > 0) dots.push({ ...line.track.at(along), opacity });
      }
      return dots;
    },
  };
}

export interface InkSpot extends Point {
  halfThickness: number;
  opacity: number;
}

const INK_LASTS_MS = 2200;

/** The stroke thins to nothing over `lift` past `to`, as the nib leaves the paper. */
export function inked(
  line: PenLine,
  { from, to, lift, thickness }: { from: number; to: number; lift: number; thickness: number },
): Drawing<InkSpot> {
  const taperAt = (along: number) => Math.min(1, (along - from) / 10 + 0.35) * clamp((to + lift - along) / lift, 0, 1);
  const spotAt = (at: Point, taper: number, ageMs: number): InkSpot => {
    const remaining = 1 - smooth(clamp((ageMs / INK_LASTS_MS - 0.35) / 0.65, 0, 1));
    return { ...at, halfThickness: (thickness / 2) * taper * (0.45 + 0.55 * remaining), opacity: remaining };
  };
  const written: Array<{ at: Point; writtenMs: number; taper: number }> = [];
  for (let along = from; along <= to + lift; along += 4) {
    written.push({ at: line.track.at(along), writtenMs: whenAlong(line, along), taper: taperAt(along) });
  }
  return {
    endsMs: whenAlong(line, to + lift) + INK_LASTS_MS,
    at(ms) {
      const spots = written.filter((spot) => spot.writtenMs <= ms).map(({ at, writtenMs, taper }) => spotAt(at, taper, ms - writtenMs));
      const nib = line.alongAt(ms);
      if (nib >= from && nib <= to + lift) spots.push(spotAt(line.track.at(nib), taperAt(nib), 0));
      return spots;
    },
  };
}
