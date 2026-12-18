import { NIB_TIP, type BeeLegs } from "../bee/Bee.tsx";
import { type Drawing, dotted, inked, type InkSpot, type PenLine, type TrailDot } from "./drawing.ts";
import { clamp, Course, type Point, smooth, Track } from "./track.ts";
import { forcedFlight, motionVariant } from "./prototypeMotion.ts";

const FLIGHTS = ["lands", "underlines", "crosses"] as const;

export type FlightKind = (typeof FLIGHTS)[number];

export function chooseFlight(random: () => number): FlightKind {
  return forcedFlight() ?? FLIGHTS[Math.floor(random() * FLIGHTS.length)]!;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where everything the flight needs to know about is, in page pixels. */
export interface Scene {
  /** The part of the page that was on screen at the tap. */
  screen: Box;
  phone: boolean;
  /** Page pixels to one of the bee drawing's units. */
  beeScale: number;
  /** The bee's feet on the Start button. */
  takeoff: Point;
  word: Box;
  letters: readonly Box[];
  underlineY: number;
  /** The bee's feet, standing on the letter it lands on. */
  perch: Point;
}

/** A stretch of the track, as distances along it. */
interface Stretch {
  from: number;
  to: number;
}

/** Everything the bee's pose at a given moment depends on. */
export interface FlightMotion extends PenLine {
  kind: FlightKind;
  scene: Scene;
  loop: Stretch | null;
  turnsRoundMs: number | null;
}

export interface Flight extends FlightMotion {
  /** When the last of the ink and the trail has gone. */
  endsMs: number;
  letterRisesMs: readonly number[];
  ink: Drawing<InkSpot> | null;
  trail: Drawing<TrailDot> | null;
}

export interface Pose {
  /** Where on the page the bee is held from. */
  at: Point;
  /** The point of the drawing that is held there. */
  holds: Point;
  /** Degrees clockwise. */
  tilt: number;
  /** Negative when the drawing is mirrored to face left, and between -1 and 1 while it turns round. */
  horizontalScale: number;
  wingBeat: number;
  legs: BeeLegs;
  landed: boolean;
  gone: boolean;
}

export const LETTER_RISE_MS = 490;
const TURN_MS = 260;
/** How long the bee takes to lean from standing upright on the start gate into its flight. */
export const SETTING_OFF_MS = 240;
const BEE_MIDDLE: Point = { x: -8, y: -38 };

export const DURATION_MS: Record<"phone" | "computer", Record<FlightKind, number>> = {
  computer: { lands: 3400, underlines: 3600, crosses: 3200 },
  phone: { lands: 2600, underlines: 2800, crosses: 2700 },
};

/** The phone's keyboard opens with the answer box, and takes about the bottom 45% of the screen. */
export function keyboardTop(scene: Scene): number {
  return scene.screen.y + scene.screen.height * 0.55;
}

export function planFlight(kind: FlightKind, scene: Scene): Flight {
  const variant = motionVariant(kind);
  const course = (variant?.course ?? COURSES[kind])(scene);
  const track = course.track();
  const durationMs = variant?.durationMs?.(scene) ?? DURATION_MS[scene.phone ? "phone" : "computer"][kind];
  const line = penLine(track, durationMs, (variant?.pace ?? PACES[kind])(course, track.length));
  const loop = loopOf(course);
  const motion: FlightMotion = {
    ...line,
    kind,
    scene,
    loop,
    turnsRoundMs: kind === "lands" ? whenItTurnsRound(line, loop) : null,
  };
  const { phone } = scene;
  const ink =
    kind === "underlines"
      ? inked(line, { from: course.marked("word"), to: course.marked("past word"), lift: inkLift(scene), thickness: phone ? 2.7 : 4 })
      : null;
  const trail =
    kind === "underlines" ? null : dotted(line, phone ? { gap: 9, tail: 330, fading: 90 } : { gap: 13, tail: 900, fading: 200 });
  return {
    ...motion,
    endsMs: Math.max(durationMs, ink?.endsMs ?? 0, trail?.endsMs ?? 0),
    letterRisesMs: scene.letters.map((letter) => whenPassed(motion, letter)),
    ink,
    trail,
  };
}

export type Mark = "loop" | "after loop" | "word" | "past word";

function loopOf(course: Course<Mark>): Stretch | null {
  const from = course.find("loop");
  const to = course.find("after loop");
  return from === undefined || to === undefined ? null : { from, to };
}

const COURSES: Record<FlightKind, (scene: Scene) => Course<Mark>> = {
  lands: (scene) => (scene.phone ? landingSweep(scene) : landingLoop(scene)),
  underlines: underline,
  crosses: (scene) => (scene.phone ? crossingOnPhone(scene) : crossing(scene)),
};

export function nibOverFeet({ takeoff, beeScale }: Scene): Point {
  return { x: takeoff.x + NIB_TIP.x * beeScale, y: takeoff.y + NIB_TIP.y * beeScale };
}

/** The landing and crossing paths are laid out for the bee's middle; this moves them onto its nib. */
export function nibFromMiddle({ beeScale }: Scene): Point {
  return { x: (NIB_TIP.x - BEE_MIDDLE.x) * beeScale, y: (NIB_TIP.y - BEE_MIDDLE.y) * beeScale };
}

/** Where the nib is with the bee standing on its letter. Every landing comes in heading left, so it faces left. */
export function nibOnPerch({ perch, beeScale }: Scene): Point {
  return { x: perch.x - NIB_TIP.x * beeScale, y: perch.y + NIB_TIP.y * beeScale };
}

/** Under the word, round a loop beyond it, and back over the top to land. */
export function landingLoop(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const end = nibOnPerch(scene);
  const left = word.x + lead.x;
  const right = left + word.width;
  const y = word.y + word.height * 0.98 + lead.y;
  const loopAt = Math.min(word.x + word.width + 120, screen.x + screen.width - 260) + lead.x;
  const radius = 64;
  return new Course<Mark>(start)
    .curve({ x: start.x - 10, y: start.y - 70 }, { x: left + word.width * 0.3, y }, { x: left + word.width * 0.6, y })
    .curve({ x: right, y }, { x: loopAt - 60, y: y + 34 }, { x: loopAt, y: y + 34 })
    .mark("loop")
    .loop(radius * 2, radius * 1.8, 12)
    .mark("after loop")
    .curve({ x: loopAt + radius * 3.4, y: y + 34 }, { x: end.x + 210, y: end.y - 74 }, end);
}

/** A phone has no room for a loop: one wide sweep under the word and back over it. */
export function landingSweep(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const end = nibOnPerch(scene);
  const left = word.x + lead.x;
  const right = left + word.width;
  const edge = screen.x + screen.width;
  const y = Math.min(word.y + word.height + 46, keyboardTop(scene) - 40) + lead.y;
  return new Course<Mark>(start)
    .curve({ x: start.x + 10, y: start.y - 20 }, { x: left + 50, y }, { x: Math.max(left + 90, right - 60), y })
    .curve({ x: Math.min(right + 180, edge + 30), y }, { x: Math.min(end.x + 100, edge + 50), y: end.y - 50 }, end);
}

/** The nib's tip, in along the word, writing as it goes, and away off the right of the screen. */
export function underline(scene: Scene): Course<Mark> {
  const { word, screen, phone } = scene;
  const start = nibOverFeet(scene);
  const y = scene.underlineY;
  const right = word.x + word.width;
  const edge = screen.x + screen.width;
  const humps = Math.max(2, Math.round(word.width / (phone ? 38 : 88)));
  const course = new Course<Mark>(start)
    .curve({ x: start.x - (phone ? 32 : 24), y: start.y - (phone ? 45 : 44) }, { x: word.x - (phone ? 30 : 80), y }, { x: word.x, y })
    .mark("word")
    .wave(right, humps, phone ? 7 : 11)
    .mark("past word");
  if (phone) {
    return course.curve({ x: right + Math.max(60, (edge - right) * 0.45), y }, { x: edge - 30, y: y - 40 }, { x: edge + 60, y: y - 120 });
  }
  return course
    .curve({ x: right + 130, y }, { x: right + 250, y: y - 10 }, { x: right + 330, y: y - 70 })
    .curve({ x: right + 410, y: y - 130 }, { x: edge - 120, y: word.y - 60 }, { x: edge + 90, y: word.y - 90 });
}

/** Past the word, one wide loop below it, and away up the right of the screen. */
function crossing(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const edge = screen.x + screen.width;
  const radius = 96;
  const y = word.y + word.height + 96 + lead.y;
  const loopAt = Math.max(screen.x + screen.width * 0.48, word.x + word.width * 0.8) + lead.x;
  return new Course<Mark>(start)
    .curve({ x: start.x + 20, y: start.y - 65 }, { x: loopAt - 160, y }, { x: loopAt, y })
    .mark("loop")
    .loop(radius * 2, radius * 1.5, 16)
    .mark("after loop")
    .curve({ x: loopAt + radius * 2.6, y }, { x: edge - 160, y: y - 180 }, { x: edge + 90, y: y - 330 });
}

function crossingOnPhone(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const edge = screen.x + screen.width;
  const radius = 62;
  const y = Math.min(word.y + word.height + 128, keyboardTop(scene) - 50) + lead.y;
  const loopAt = screen.x + screen.width * 0.46 + lead.x;
  return new Course<Mark>(start)
    .curve({ x: start.x + 50, y: start.y - 35 }, { x: loopAt - 40, y }, { x: loopAt, y })
    .mark("loop")
    .loop(radius * 2, radius * 1.5, 10)
    .mark("after loop")
    .curve({ x: loopAt + radius * 2.6, y }, { x: edge - 40, y: y - 130 }, { x: edge + 90, y: y - 250 });
}

export const PACES: Record<FlightKind, (course: Course<Mark>, length: number) => (share: number) => number> = {
  lands: () => cruise(0.18, 0.35),
  crosses: () => (t) => 0.35 * t + 0.65 * smooth(t),
  underlines: (course, length) =>
    smoothRun([
      [0, 0],
      [0.15, course.marked("word") / length],
      [0.4, course.marked("past word") / length],
      [1, 1],
    ]),
};

/** Speeds up from rest over the first share of the flight, holds its speed, and slows to rest over the last. */
export function cruise(speedingUp: number, slowingDown: number): (share: number) => number {
  const rampDistance = (u: number) => u ** 3 - u ** 4 / 2;
  const whole = 1 - speedingUp / 2 - slowingDown / 2;
  return (t) => {
    const up = speedingUp * rampDistance(clamp(t / speedingUp, 0, 1));
    const steady = clamp(t - speedingUp, 0, 1 - speedingUp - slowingDown);
    const down = slowingDown * (0.5 - rampDistance(clamp((1 - t) / slowingDown, 0, 1)));
    return (up + steady + down) / whole;
  };
}

/** A monotone curve through the given stops, from rest, so that the pace never jerks or doubles back between them. */
export function smoothRun(stops: ReadonlyArray<readonly [number, number]>): (share: number) => number {
  const slopes = stops.slice(1).map(([x, y], i) => (y - stops[i]![1]) / (x - stops[i]![0]));
  const tangents = stops.map((_, i) => {
    if (i === 0) return 0;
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
    return (
      (2 * u ** 3 - 3 * u ** 2 + 1) * y0 +
      (u ** 3 - 2 * u ** 2 + u) * h * tangents[i]! +
      (3 * u ** 2 - 2 * u ** 3) * y1 +
      (u ** 3 - u ** 2) * h * tangents[i + 1]!
    );
  };
}

function penLine(track: Track, durationMs: number, progress: (share: number) => number): PenLine {
  return { track, durationMs, alongAt: (ms) => progress(clamp(ms / durationMs, 0, 1)) * track.length };
}

function settling(flight: FlightMotion, distance: number): number {
  if (flight.kind !== "lands") return 0;
  return smooth(clamp((distance / flight.track.length - 0.9) / 0.1, 0, 1));
}

/** It turns round once, when it first heads back left after the loop, to come in and land. */
function whenItTurnsRound(line: PenLine, loop: Stretch | null): number | null {
  const after = loop?.to ?? line.track.length * 0.4;
  for (let ms = 0; ms <= line.durationMs; ms += 8) {
    const distance = line.alongAt(ms);
    if (distance > after && line.track.heading(distance).x < -0.1) return ms;
  }
  return null;
}

function horizontalScaleAt(flight: FlightMotion, ms: number): number {
  if (flight.turnsRoundMs === null) return 1;
  return 1 - 2 * smooth(clamp((ms - flight.turnsRoundMs) / TURN_MS, 0, 1));
}

function tiltAt(flight: FlightMotion, distance: number, horizontalScale: number): number {
  const heading = flight.track.heading(distance, flight.kind === "underlines" ? 46 : 26);
  const level = flight.kind === "underlines" ? -8 + heading.y * 24 : horizontalScale * heading.y * 26;
  const { loop } = flight;
  if (!loop) return level;
  const inside = smooth(clamp((distance - loop.from) / 60, 0, 1)) * smooth(clamp((loop.to - distance) / 60, 0, 1));
  const roll = (Math.atan2(heading.y, heading.x) * 180) / Math.PI;
  return level + (roll - level) * inside;
}

function leaned(flight: FlightMotion, tilt: number, ms: number): number {
  const variant = motionVariant(flight.kind);
  if (variant?.tilt) return variant.tilt(tilt, ms, flight);
  return tilt * smooth(clamp(ms / SETTING_OFF_MS, 0, 1));
}

export function poseAt(flight: FlightMotion, ms: number): Pose {
  const distance = flight.alongAt(ms);
  const settle = settling(flight, distance);
  const horizontalScale = horizontalScaleAt(flight, ms);
  const flown = ms >= flight.durationMs;
  const beating = settle < 0.95;
  return {
    at: flight.track.at(distance),
    holds: NIB_TIP,
    tilt: leaned(flight, tiltAt(flight, distance, horizontalScale) * (1 - settle), ms),
    horizontalScale,
    wingBeat: beating ? 13 * (1 - settle) * Math.sin((2 * Math.PI * 11 * ms) / 1000) : 0,
    legs: settle > 0.6 ? "standing" : "flying",
    landed: flown && flight.kind === "lands",
    gone: flown && flight.kind !== "lands",
  };
}

/** Where a point of the bee drawing is on the page, in this pose. */
export function onPage(pose: Pose, scale: number, point: Point): Point {
  const x = (point.x - pose.holds.x) * scale * pose.horizontalScale;
  const y = (point.y - pose.holds.y) * scale;
  const turn = (pose.tilt * Math.PI) / 180;
  return {
    x: pose.at.x + x * Math.cos(turn) - y * Math.sin(turn),
    y: pose.at.y + x * Math.sin(turn) + y * Math.cos(turn),
  };
}

/** Where the page feels the bee pass: at its nib while it underlines, and at its middle otherwise. */
export function beeAt(flight: FlightMotion, pose: Pose): Point {
  return flight.kind === "underlines" ? pose.at : onPage(pose, flight.scene.beeScale, BEE_MIDDLE);
}

/** A letter rises as the bee passes it, and the last of them by halfway through the flight. */
function whenPassed(flight: FlightMotion, letter: Box): number {
  const passed = letter.x + letter.width * 0.35 + (flight.kind === "underlines" ? 0 : 24);
  const soonest = flight.durationMs * 0.1;
  const latest = flight.durationMs * 0.5;
  for (let ms = soonest; ms < latest; ms += 8) {
    if (beeAt(flight, poseAt(flight, ms)).x > passed) return ms;
  }
  return latest;
}

/** The nib lifts off the paper a little past the last letter. */
export function inkLift(scene: Scene): number {
  return 34 * scene.beeScale;
}

/** How far round the bee its reach has spread: the old page goes, and the new one comes, inside it. */
export function reachAt(flight: Flight, ms: number): number {
  const { screen, phone } = flight.scene;
  const share = clamp(ms / flight.durationMs, 0, 1);
  const widening = smooth(clamp((share - 0.06) / 0.62, 0, 1)) ** 1.5;
  return (phone ? 60 : 110) + Math.hypot(screen.width, screen.height) * widening;
}

/** How far the blue panel is from its first shape to its second. */
export function panelShareAt(flight: Flight, ms: number): number {
  return smooth(clamp((ms / flight.durationMs - 0.04) / 0.5, 0, 1));
}

/**
 * The last letter, or the one before when that is taller, so that the bee hides no
 * letter. `inkTops` are how far above the baseline each letter's ink reaches.
 */
export function landingLetter(inkTops: readonly number[]): number {
  const last = inkTops.length - 1;
  if (last < 1) return last;
  return inkTops[last - 1]! > inkTops[last]! + 0.06 ? last - 1 : last;
}
