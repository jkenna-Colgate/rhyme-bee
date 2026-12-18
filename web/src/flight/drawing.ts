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

export function whenAlong(line: PenLine, distance: number): number {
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

/**
 * Dots `gap` apart behind the pen. Those more than `tail` behind it fade out over
 * `fading`, and once the pen stops the dots catch up with it.
 */
export function dotted(line: PenLine, { gap, tail, fading }: { gap: number; tail: number; fading: number }): Drawing<TrailDot> {
  return {
    endsMs: line.durationMs + DOTS_CATCH_UP_MS,
    at(ms) {
      const pen = line.alongAt(ms);
      const after = clamp((ms - line.durationMs) / DOTS_CATCH_UP_MS, 0, 1);
      const from = pen - tail + (tail + 60) * smooth(after);
      const dots: TrailDot[] = [];
      for (let along = 0; along < pen - 4; along += gap) {
        const opacity = clamp((along - from) / fading, 0, 1) * (1 - 0.4 * after);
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

/**
 * A solid stroke `pen` thick from `from` to `to`, thinning to nothing over `lift` as the
 * nib leaves the paper. Each spot holds, then thins and fades, and is gone INK_LASTS_MS after it was written.
 */
export function inked(
  line: PenLine,
  { from, to, lift, pen }: { from: number; to: number; lift: number; pen: number },
): Drawing<InkSpot> {
  const written: Array<{ at: Point; writtenMs: number; taper: number }> = [];
  for (let along = from; along <= to + lift; along += 4) {
    written.push({
      at: line.track.at(along),
      writtenMs: whenAlong(line, along),
      taper: Math.min(1, (along - from) / 10 + 0.35) * clamp((to + lift - along) / lift, 0, 1),
    });
  }
  return {
    endsMs: whenAlong(line, to + lift) + INK_LASTS_MS,
    at: (ms) =>
      written
        .filter((spot) => spot.writtenMs <= ms)
        .map(({ at, writtenMs, taper }) => {
          const left = 1 - smooth(clamp(((ms - writtenMs) / INK_LASTS_MS - 0.35) / 0.65, 0, 1));
          return { ...at, halfThickness: (pen / 2) * taper * (0.45 + 0.55 * left), opacity: left };
        }),
  };
}
