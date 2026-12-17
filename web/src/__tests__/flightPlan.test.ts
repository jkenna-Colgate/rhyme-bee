import { describe, expect, it } from "vitest";
import { BEE_FRAME } from "../bee/Bee.tsx";
import {
  chooseFlight,
  inkAt,
  keyboardTop,
  landingLetter,
  onPage,
  planFlight,
  poseAt,
  trailAt,
  type Box,
  type FlightKind,
  type Scene,
} from "../flight/flightPlan.ts";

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
  it("lands 3 times in 5, underlines once and flies across once", () => {
    const draws = Array.from({ length: 100 }, (_, i) => chooseFlight(() => i / 100));
    const count = (kind: string) => draws.filter((d) => d === kind).length;
    expect(count("lands")).toBe(60);
    expect(count("underlines")).toBe(20);
    expect(count("crosses")).toBe(20);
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

describe("a flight on a phone", () => {
  const phones = {
    "390 by 844": phone(390, 844, { takeoff: 329, word: 149 }, 154),
    "375 by 667": phone(375, 667, { takeoff: 329, word: 149 }, 148),
    "320 by 568": phone(320, 568, { takeoff: 294, word: 94 }, 115),
    "320 by 568, with a long Seed Word": phone(320, 568, { takeoff: 294, word: 94 }, 255),
  };
  const kinds: FlightKind[] = ["lands", "underlines", "crosses"];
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
      for (const dot of trailAt(flight, ms)) lowest = Math.max(lowest, dot.y);
      for (const spot of inkAt(flight, ms)) lowest = Math.max(lowest, spot.y + spot.halfThickness);
    }
    return lowest;
  }

  describe.each(Object.entries(phones))("%s", (_, scene) => {
    it.each(kinds)("keeps the bee, its trail and its ink above the keyboard when it %s", (kind) => {
      expect(lowestPoint(kind, scene)).toBeLessThan(keyboardTop(scene));
    });
  });
});
