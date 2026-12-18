import { describe, expect, it } from "vitest";
import { dotted, type PenLine } from "../flight/drawing.ts";
import { type Point, Track } from "../flight/track.ts";

/** A pen that draws the whole of `track` in a second, at an even pace. */
function drawnInASecond(track: Track): PenLine {
  return { track, durationMs: 1000, alongAt: (ms) => track.length * Math.min(ms / 1000, 1) };
}

function gapsBetween(dots: readonly Point[]): number[] {
  return dots.slice(1).map((dot, i) => Math.hypot(dot.x - dots[i]!.x, dot.y - dots[i]!.y));
}

const style = { gap: 13, tail: 10_000, fading: 1 };

describe("dots drawn along a line", () => {
  it("sit 13 apart along a straight line", () => {
    const line = drawnInASecond(Track.through([{ x: 0, y: 0 }, { x: 300, y: 0 }]));
    const gaps = gapsBetween(dotted(line, style).at(1000));
    expect(gaps.length).toBeGreaterThan(20);
    for (const gap of gaps) expect(gap).toBeCloseTo(13, 6);
  });

  it("sit evenly round a circle, an arc of 13 apart", () => {
    const radius = 50;
    const circle = Array.from({ length: 158 }, (_, i) => {
      const turn = (2 * Math.PI * i) / 157;
      return { x: radius * Math.cos(turn), y: radius * Math.sin(turn) };
    });
    const gaps = gapsBetween(dotted(drawnInASecond(Track.through(circle)), style).at(1000));
    expect(gaps.length).toBeGreaterThan(20);
    const chordOf13 = 2 * radius * Math.sin(13 / (2 * radius));
    for (const gap of gaps) expect(gap).toBeCloseTo(chordOf13, 1);
  });
});
