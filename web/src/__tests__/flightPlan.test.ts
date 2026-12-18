import { describe, expect, it } from "vitest";
import { BEE_FRAME, NIB_TIP } from "../bee/Bee.tsx";
import {
  chooseFlight,
  keyboardTop,
  landingLetter,
  onPage,
  planFlight,
  poseAt,
  type Box,
  type FlightKind,
  type Scene,
} from "../flight/flightPlan.ts";
import type { Track } from "../flight/track.ts";

/** How high each letter's ink reaches in the Seed Word's type, measured in Chrome. */
const INK_TOP: Record<string, number> = {
  a: 0.49, c: 0.49, d: 0.72, e: 0.49, f: 0.73, i: 0.73, l: 0.72, o: 0.49, t: 0.68, u: 0.48, y: 0.48,
};

function landsOn(word: string): string {
  return word[landingLetter([...word].map((letter) => INK_TOP[letter]!))]!;
}

describe("the letter the bee lands on", () => {
  it("is the last letter when nothing before it is taller", () => {
    expect(landsOn("cloud")).toBe("d");
  });

  it("is the one before when that is taller, so the bee hides no letter", () => {
    expect(landsOn("ate")).toBe("t");
    expect(landsOn("facility")).toBe("t");
  });
});

describe("the flight picked on each opening", () => {
  it("lands, underlines and flies across equally often", () => {
    const draws = Array.from({ length: 300 }, (_, i) => chooseFlight(() => i / 300));
    const count = (kind: string) => draws.filter((d) => d === kind).length;
    expect(count("lands")).toBe(100);
    expect(count("underlines")).toBe(100);
    expect(count("crosses")).toBe(100);
  });
});

/** A phone's opening as measured in Chrome: the Start button, and the Seed Word set across `wordWidth`. */
function phone(width: number, height: number, top: { takeoff: number; word: number }, wordWidth: number): Scene {
  const size = wordWidth / 3;
  const letters: Box[] = [0, 1, 2].map((i) => ({ x: 20 + i * size, y: top.word, width: size, height: 70 }));
  return {
    screen: { x: 0, y: 0, width, height },
    phone: true,
    beeScale: 0.5,
    takeoff: { x: 58, y: top.takeoff },
    word: { x: 20, y: top.word, width: wordWidth, height: 70 },
    letters,
    underlineY: top.word + 66,
    perch: { x: 20 + wordWidth - size / 2, y: top.word + 6 },
  };
}

/** A computer's opening at 1280 by 800, laid out roughly as the page sets it. */
function computer(): Scene {
  const word: Box = { x: 470, y: 220, width: 330, height: 110 };
  const size = word.width / 3;
  return {
    screen: { x: 0, y: 0, width: 1280, height: 800 },
    phone: false,
    beeScale: 0.8,
    takeoff: { x: 560, y: 540 },
    word,
    letters: [0, 1, 2].map((i) => ({ ...word, x: word.x + i * size, width: size })),
    underlineY: word.y + 103,
    perch: { x: word.x + word.width - size / 2, y: word.y + 6 },
  };
}

const phones = {
  "390 by 844": phone(390, 844, { takeoff: 329, word: 149 }, 154),
  "375 by 667": phone(375, 667, { takeoff: 329, word: 149 }, 148),
  "320 by 568": phone(320, 568, { takeoff: 294, word: 94 }, 115),
  "320 by 568, with a long Seed Word": phone(320, 568, { takeoff: 294, word: 94 }, 255),
};
const layouts = { "a computer": computer(), ...phones };
const kinds: FlightKind[] = ["lands", "underlines", "crosses"];

/** The most the line turns, in degrees, between one 2px step along it and the next. */
function sharpestTurn(track: Track): number {
  const points = Array.from({ length: Math.floor(track.length / 2) + 1 }, (_, i) => track.at(i * 2));
  let sharpest = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1]!, points[i]!, points[i + 1]!];
    const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
  }
  return (sharpest * 180) / Math.PI;
}

describe("the line the bee draws", () => {
  describe.each(Object.entries(layouts))("on %s", (_, scene) => {
    it.each(kinds)("turns no corner when it %s", (kind) => {
      expect(sharpestTurn(planFlight(kind, scene).track)).toBeLessThan(8);
    });

    it.each(kinds)("comes from the nib's tip at every moment when it %s", (kind) => {
      const flight = planFlight(kind, scene);
      let furthest = 0;
      for (let ms = 0; ms <= flight.durationMs; ms += 8) {
        const nib = onPage(poseAt(flight, ms), scene.beeScale, NIB_TIP);
        const head = flight.track.at(flight.alongAt(ms));
        furthest = Math.max(furthest, Math.hypot(nib.x - head.x, nib.y - head.y));
      }
      expect(furthest).toBeLessThan(1);
    });
  });
});

describe("the bee setting off", () => {
  describe.each(Object.entries(layouts))("on %s", (_, scene) => {
    it.each(kinds)("leaves the start gate standing upright when it %s", (kind) => {
      expect(poseAt(planFlight(kind, scene), 0).tilt).toBeCloseTo(0, 6);
    });

    it.each([
      ["lands", 64],
      ["underlines", 0],
    ] as const)("is on its way when it %s, flying a pixel or more in the frame from %ims", (kind, fromMs) => {
      const flight = planFlight(kind, scene);
      expect(flight.alongAt(fromMs + 16) - flight.alongAt(fromMs)).toBeGreaterThanOrEqual(1);
    });

    it("never lands faster than half as fast again as its average", () => {
      const flight = planFlight("lands", scene);
      const average = flight.track.length / flight.durationMs;
      let fastest = 0;
      for (let ms = 0; ms < flight.durationMs; ms += 16) {
        fastest = Math.max(fastest, (flight.alongAt(ms + 16) - flight.alongAt(ms)) / 16);
      }
      expect(fastest).toBeLessThan(1.5 * average);
    });
  });
});

describe("the underline", () => {
  describe.each(Object.entries(layouts))("on %s", (_, scene) => {
    it("is written at one steady speed from the start of the word to its end", () => {
      const flight = planFlight("underlines", scene);
      const nibX = (ms: number) => flight.track.at(flight.alongAt(ms)).x;
      const firstMs = (reached: (ms: number) => boolean) => {
        let ms = 0;
        while (!reached(ms)) ms++;
        return ms;
      };
      const writesFrom = firstMs((ms) => flight.ink!.at(ms).length > 0);
      const writesTo = firstMs((ms) => nibX(ms) >= scene.word.x + scene.word.width);
      const speeds: number[] = [];
      for (let ms = writesFrom; ms + 16 < writesTo; ms += 16) speeds.push(flight.alongAt(ms + 16) - flight.alongAt(ms));
      expect(speeds.length).toBeGreaterThan(10);
      expect(Math.max(...speeds) / Math.min(...speeds)).toBeLessThan(1.01);
    });
  });
});

describe("a flight on a phone", () => {
  const { x, y, width, height } = BEE_FRAME;
  const frameCorners = [
    { x, y },
    { x: x + width, y },
    { x, y: y + height },
    { x: x + width, y: y + height },
  ];

  /** The lowest the space the bee fills, its dotted trail or its ink reaches, at any moment from the tap. */
  function lowestPoint(kind: FlightKind, scene: Scene): number {
    const flight = planFlight(kind, scene);
    let lowest = -Infinity;
    for (let ms = 0; ms <= flight.endsMs; ms += 8) {
      if (ms <= flight.durationMs) {
        const pose = poseAt(flight, ms);
        for (const corner of frameCorners) lowest = Math.max(lowest, onPage(pose, scene.beeScale, corner).y);
      }
      for (const dot of flight.trail?.at(ms) ?? []) lowest = Math.max(lowest, dot.y);
      for (const spot of flight.ink?.at(ms) ?? []) lowest = Math.max(lowest, spot.y + spot.halfThickness);
    }
    return lowest;
  }

  describe.each(Object.entries(phones))("%s", (_, scene) => {
    it.each(kinds)("keeps the bee, its trail and its ink above the keyboard when it %s", (kind) => {
      expect(lowestPoint(kind, scene)).toBeLessThan(keyboardTop(scene));
    });
  });
});
