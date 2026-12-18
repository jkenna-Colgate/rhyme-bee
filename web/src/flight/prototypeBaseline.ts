// PROTOTYPE, throwaway, never merge: the two motions already seen, for comparison.
// "main" is what is live now; "A" is the first fix (fix/landing-pace-and-underline-start).
import { clamp, Course, smooth } from "./track.ts";
import { nibOverFeet, type Mark, type Scene } from "./flightPlan.ts";
import type { MotionVariant } from "./prototypeMotion.ts";

const noLean = (tilt: number) => tilt;

export const BASELINE_LANDINGS: MotionVariant[] = [
  { key: "main", name: "live now", pace: () => (t) => (1 - (1 - t) ** 2.1) * (0.5 + 0.5 * smooth(clamp(t / 0.22, 0, 1))), tilt: noLean },
  { key: "A", name: "first fix: cruise, lean in from upright" },
];

function mainSmoothRun(stops: ReadonlyArray<readonly [number, number]>): (share: number) => number {
  const slopes = stops.slice(1).map(([x, y], i) => (y - stops[i]![1]) / (x - stops[i]![0]));
  const tangents = stops.map((_, i) => {
    if (i === 0) return slopes[0]!;
    if (i === stops.length - 1) return slopes.at(-1)!;
    const [a, b] = [slopes[i - 1]!, slopes[i]!];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    let i = 0;
    while (i < stops.length - 2 && t > stops[i + 1]![0]) i++;
    const [x0, y0] = stops[i]!;
    const [x1, y1] = stops[i + 1]!;
    const h = x1 - x0;
    const u = clamp((t - x0) / h, 0, 1);
    return (2 * u ** 3 - 3 * u ** 2 + 1) * y0 + (u ** 3 - 2 * u ** 2 + u) * h * tangents[i]! + (3 * u ** 2 - 2 * u ** 3) * y1 + (u ** 3 - u ** 2) * h * tangents[i + 1]!;
  };
}

function mainUnderline(scene: Scene): Course<Mark> {
  const { word, screen, phone } = scene;
  const start = nibOverFeet(scene);
  const y = scene.underlineY;
  const right = word.x + word.width;
  const edge = screen.x + screen.width;
  const humps = Math.max(2, Math.round(word.width / (phone ? 38 : 88)));
  const course = new Course<Mark>(start)
    .curve({ x: start.x - (phone ? 32 : 24), y: start.y - (phone ? 45 : 44) }, { x: word.x - (phone ? 38 : 110), y }, { x: word.x, y })
    .mark("word")
    .wave(right, humps, phone ? 7 : 11)
    .mark("past word");
  if (phone) return course.curve({ x: right + Math.max(60, (edge - right) * 0.45), y }, { x: edge - 30, y: y - 40 }, { x: edge + 60, y: y - 120 });
  return course.curve({ x: right + 130, y }, { x: right + 250, y: y - 10 }, { x: right + 330, y: y - 70 }).curve({ x: right + 410, y: y - 130 }, { x: edge - 120, y: word.y - 60 }, { x: edge + 90, y: word.y - 90 });
}

export const BASELINE_UNDERLINES: MotionVariant[] = [
  {
    key: "main",
    name: "live now",
    course: mainUnderline,
    pace: (course, length) => mainSmoothRun([[0, 0], [0.1, course.marked("word") / length], [0.36, course.marked("past word") / length], [1, 1]]),
    tilt: noLean,
  },
  { key: "A", name: "first fix: from rest, lean in from upright" },
];
