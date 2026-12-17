import { NIB_TIP, type BeeLegs } from "../bee/Bee.tsx";
import { clamp, Course, distanceBetween, type Point, Track } from "./track.ts";

export type FlightKind = "lands" | "underlines" | "crosses";

export function chooseFlight(random: () => number): FlightKind {
  const draw = random() * 5;
  if (draw < 3) return "lands";
  return draw < 4 ? "underlines" : "crosses";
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
  /** The height the underline's ink runs at. */
  underline: number;
  /** The bee's feet, standing on the letter it lands on. */
  perch: Point;
}

export interface Flight {
  kind: FlightKind;
  scene: Scene;
  track: Track;
  /** How long the bee is in the air, in milliseconds. */
  duration: number;
  /** When the last of the ink and the trail has gone. */
  ends: number;
  /** When each letter of the Seed Word starts to rise. */
  letterRises: readonly number[];
  progress: (share: number) => number;
  loop: { from: number; to: number } | null;
  turnsRound: number | null;
  ink: { from: number; to: number } | null;
}

export interface Pose {
  /** Where on the page the bee is held from. */
  at: Point;
  /** The point of the drawing that is held there. */
  holds: Point;
  /** Degrees clockwise. */
  tilt: number;
  /** 1 facing right, -1 facing left. */
  facing: number;
  wingBeat: number;
  legs: BeeLegs;
  landed: boolean;
  gone: boolean;
}

export const LETTER_RISE_MS = 490;
export const INK_LASTS_MS = 2200;
const TRAIL_CATCHES_UP_MS = 700;
const TURN_MS = 260;
const FEET: Point = { x: 0, y: 0 };
const MIDDLE: Point = { x: -8, y: -38 };

const DURATION: Record<"phone" | "computer", Record<FlightKind, number>> = {
  computer: { lands: 3400, underlines: 3600, crosses: 3200 },
  phone: { lands: 2600, underlines: 2800, crosses: 2700 },
};

/** The phone's keyboard opens with the answer box, and takes about the bottom 45% of the screen. */
export function keyboardTop(scene: Scene): number {
  return scene.screen.y + scene.screen.height * 0.55;
}

export function planFlight(kind: FlightKind, scene: Scene): Flight {
  const course = COURSES[kind](scene);
  const track = course.track();
  const duration = DURATION[scene.phone ? "phone" : "computer"][kind];
  const progress = PACES[kind](course, track.length);
  const loop = loopOf(course);
  const ink = kind === "underlines" ? { from: course.marked("word"), to: course.marked("past word") } : null;
  const flight: Flight = {
    kind,
    scene,
    track,
    duration,
    ends: duration,
    letterRises: [],
    progress,
    loop,
    turnsRound: null,
    ink,
  };
  flight.turnsRound = kind === "lands" ? whenItTurnsRound(flight) : null;
  flight.letterRises = scene.letters.map((letter) => whenPassed(flight, letter));
  flight.ends = Math.max(
    duration + (kind === "underlines" ? 0 : TRAIL_CATCHES_UP_MS),
    ink ? timeAt(flight, ink.to + inkLift(scene)) + INK_LASTS_MS : 0,
  );
  return flight;
}

function loopOf(course: Course): Flight["loop"] {
  const from = course.find("loop");
  const to = course.find("after loop");
  return from === undefined || to === undefined ? null : { from, to };
}

const COURSES: Record<FlightKind, (scene: Scene) => Course> = {
  lands: (scene) => (scene.phone ? landingSweep(scene) : landingLoop(scene)),
  underlines: underline,
  crosses: (scene) => (scene.phone ? crossingOnPhone(scene) : crossing(scene)),
};

function middleOverFeet(scene: Scene): Point {
  return { x: scene.takeoff.x + MIDDLE.x * scene.beeScale, y: scene.takeoff.y + MIDDLE.y * scene.beeScale };
}

/** Under the word, round a loop beyond it, and back over the top to land. */
function landingLoop(scene: Scene): Course {
  const { word, perch, screen } = scene;
  const start = middleOverFeet(scene);
  const right = word.x + word.width;
  const y = word.y + word.height * 0.98;
  const loopAt = Math.min(right + 120, screen.x + screen.width - 260);
  const radius = 64;
  return new Course(start)
    .curve({ x: start.x - 10, y: start.y - 70 }, { x: word.x + word.width * 0.3, y }, { x: word.x + word.width * 0.6, y })
    .curve({ x: right, y }, { x: loopAt - 60, y: y + 34 }, { x: loopAt, y: y + 34 })
    .mark("loop")
    .loop(radius * 2, radius * 1.8, 12)
    .mark("after loop")
    .curve({ x: loopAt + radius * 3.4, y: y + 34 }, { x: perch.x + 210, y: perch.y - 74 }, perch);
}

/** A phone has no room for a loop: one wide sweep under the word and back over it. */
function landingSweep(scene: Scene): Course {
  const { word, perch, screen } = scene;
  const start = middleOverFeet(scene);
  const right = word.x + word.width;
  const edge = screen.x + screen.width;
  const y = Math.min(word.y + word.height + 46, keyboardTop(scene) - 40);
  return new Course(start)
    .curve({ x: start.x + 4, y: start.y - 46 }, { x: word.x + 50, y }, { x: Math.max(word.x + 90, right - 60), y })
    .curve({ x: Math.min(right + 100, edge + 30), y }, { x: Math.min(perch.x + 130, edge + 10), y: perch.y - 78 }, perch);
}

/** The nib's tip, in along the word, writing as it goes, and away off the right of the screen. */
function underline(scene: Scene): Course {
  const { word, screen, phone, beeScale } = scene;
  const start = { x: scene.takeoff.x + NIB_TIP.x * beeScale, y: scene.takeoff.y + NIB_TIP.y * beeScale };
  const y = scene.underline;
  const right = word.x + word.width;
  const edge = screen.x + screen.width;
  const humps = Math.max(2, Math.round(word.width / (phone ? 38 : 88)));
  const course = new Course(start)
    .curve({ x: start.x - (phone ? 12 : 24), y: start.y - (phone ? 34 : 44) }, { x: word.x - (phone ? 22 : 34), y }, { x: word.x, y })
    .mark("word")
    .wave(right, humps, phone ? 7 : 11)
    .mark("past word");
  if (phone) {
    return course.curve({ x: right + (edge - right) * 0.45, y: y + 8 }, { x: edge - 30, y: y - 40 }, { x: edge + 60, y: y - 120 });
  }
  return course
    .curve({ x: right + 130, y: y + 26 }, { x: right + 250, y: y - 10 }, { x: right + 330, y: y - 70 })
    .curve({ x: right + 400, y: y - 122 }, { x: edge - 120, y: word.y - 60 }, { x: edge + 90, y: word.y - 90 });
}

/** Past the word, one wide loop below it, and away up the right of the screen. */
function crossing(scene: Scene): Course {
  const { word, screen } = scene;
  const start = middleOverFeet(scene);
  const edge = screen.x + screen.width;
  const radius = 96;
  const y = word.y + word.height + 96;
  const loopAt = Math.max(screen.x + screen.width * 0.48, word.x + word.width * 0.8);
  return new Course(start)
    .curve({ x: start.x + 6, y: start.y - 90 }, { x: loopAt - 240, y: y + 10 }, { x: loopAt, y })
    .mark("loop")
    .loop(radius * 2, radius * 1.5, 16)
    .mark("after loop")
    .curve({ x: loopAt + radius * 2.6, y }, { x: edge - 160, y: y - 180 }, { x: edge + 90, y: y - 330 });
}

function crossingOnPhone(scene: Scene): Course {
  const { word, screen } = scene;
  const start = middleOverFeet(scene);
  const edge = screen.x + screen.width;
  const radius = 62;
  const y = Math.min(word.y + word.height + 128, keyboardTop(scene) - 30);
  const loopAt = screen.x + screen.width * 0.46;
  return new Course(start)
    .curve({ x: start.x + 6, y: start.y - 60 }, { x: loopAt - 90, y }, { x: loopAt, y })
    .mark("loop")
    .loop(radius * 2, radius * 1.5, 10)
    .mark("after loop")
    .curve({ x: loopAt + radius * 2.6, y }, { x: edge - 40, y: y - 130 }, { x: edge + 90, y: y - 250 });
}

const PACES: Record<FlightKind, (course: Course, length: number) => (share: number) => number> = {
  lands: () => (t) => (1 - (1 - t) ** 2.1) * (0.5 + 0.5 * smooth(clamp(t / 0.22, 0, 1))),
  crosses: () => (t) => 0.35 * t + 0.65 * smooth(t),
  // Unhurried and even along the word, which it reaches a tenth of the way in and leaves at 36%.
  underlines: (course, length) =>
    smoothRun([
      [0, 0],
      [0.1, course.marked("word") / length],
      [0.36, course.marked("past word") / length],
      [1, 1],
    ]),
};

/** A monotone curve through the given stops, so that the pace never jerks or doubles back between them. */
function smoothRun(stops: ReadonlyArray<readonly [number, number]>): (share: number) => number {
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
    return (
      (2 * u ** 3 - 3 * u ** 2 + 1) * y0 +
      (u ** 3 - 2 * u ** 2 + u) * h * tangents[i]! +
      (3 * u ** 2 - 2 * u ** 3) * y1 +
      (u ** 3 - u ** 2) * h * tangents[i + 1]!
    );
  };
}

export function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function distanceAt(flight: Flight, ms: number): number {
  return flight.progress(clamp(ms / flight.duration, 0, 1)) * flight.track.length;
}

function timeAt(flight: Flight, distance: number): number {
  let low = 0;
  let high = flight.duration;
  for (let i = 0; i < 32; i++) {
    const middle = (low + high) / 2;
    if (distanceAt(flight, middle) < distance) low = middle;
    else high = middle;
  }
  return high;
}

function settling(flight: Flight, distance: number): number {
  if (flight.kind !== "lands") return 0;
  return smooth(clamp((distance / flight.track.length - 0.9) / 0.1, 0, 1));
}

/** It turns round once, when it first heads back left after the loop, to come in and land. */
function whenItTurnsRound(flight: Flight): number | null {
  const after = flight.loop?.to ?? flight.track.length * 0.4;
  for (let ms = 0; ms <= flight.duration; ms += 8) {
    const distance = distanceAt(flight, ms);
    if (distance > after && flight.track.heading(distance).x < -0.1) return ms;
  }
  return null;
}

function facingAt(flight: Flight, ms: number): number {
  if (flight.turnsRound === null) return 1;
  const facing = 1 - 2 * smooth(clamp((ms - flight.turnsRound) / TURN_MS, 0, 1));
  return Math.sign(facing || -1) * Math.max(Math.abs(facing), 0.3);
}

function tiltAt(flight: Flight, distance: number, facing: number): number {
  const heading = flight.track.heading(distance, flight.kind === "underlines" ? 46 : 26);
  const level = flight.kind === "underlines" ? -8 + heading.y * 24 : Math.sign(facing) * heading.y * 26;
  const { loop } = flight;
  if (!loop) return level;
  const inside = smooth(clamp((distance - loop.from) / 20, 0, 1)) * smooth(clamp((loop.to - distance) / 20, 0, 1));
  const roll = (Math.atan2(heading.y, heading.x) * 180) / Math.PI;
  return level + (roll - level) * inside;
}

export function poseAt(flight: Flight, ms: number): Pose {
  const distance = distanceAt(flight, ms);
  const settle = settling(flight, distance);
  const facing = facingAt(flight, ms);
  const flown = ms >= flight.duration;
  const holds = flight.kind === "underlines" ? NIB_TIP : mix(MIDDLE, FEET, settle);
  const beating = settle < 0.95;
  return {
    at: flight.track.at(distance),
    holds,
    tilt: tiltAt(flight, distance, facing) * (1 - settle),
    facing,
    wingBeat: beating ? 13 * (1 - settle) * Math.sin((2 * Math.PI * 11 * ms) / 1000) : 0,
    legs: settle > 0.6 ? "standing" : "flying",
    landed: flown && flight.kind === "lands",
    gone: flown && flight.kind !== "lands",
  };
}

/** Where a point of the bee drawing is on the page, in this pose. */
export function onPage(pose: Pose, scale: number, point: Point): Point {
  const x = (point.x - pose.holds.x) * scale * pose.facing;
  const y = (point.y - pose.holds.y) * scale;
  const turn = (pose.tilt * Math.PI) / 180;
  return {
    x: pose.at.x + x * Math.cos(turn) - y * Math.sin(turn),
    y: pose.at.y + x * Math.sin(turn) + y * Math.cos(turn),
  };
}

/** A letter rises as the bee passes it, and the last of them by halfway through the flight. */
function whenPassed(flight: Flight, letter: Box): number {
  const passed = letter.x + letter.width * 0.35 + (flight.kind === "underlines" ? 0 : 24);
  const soonest = flight.duration * 0.1;
  const latest = flight.duration * 0.5;
  for (let ms = soonest; ms < latest; ms += 8) {
    if (poseAt(flight, ms).at.x > passed) return ms;
  }
  return latest;
}

/** The nib lifts off the paper a little past the last letter. */
function inkLift(scene: Scene): number {
  return 34 * scene.beeScale;
}

export interface InkSpot {
  x: number;
  y: number;
  /** Half the line's thickness here. */
  half: number;
  opacity: number;
}

/** The underline as it is at `ms`: each spot of ink holds, then thins and fades, and is gone INK_LASTS_MS after it was written. */
export function inkAt(flight: Flight, ms: number): InkSpot[] {
  if (!flight.ink) return [];
  const pen = flight.scene.phone ? 2.7 : 4;
  return inkSpotsOf(flight)
    .filter((spot) => spot.written <= ms)
    .map(({ at, written, taper }) => {
      const age = (ms - written) / INK_LASTS_MS;
      const left = 1 - smooth(clamp((age - 0.35) / 0.65, 0, 1));
      return { ...at, half: (pen / 2) * taper * (0.45 + 0.55 * left), opacity: left };
    });
}

const inkSpots = new WeakMap<Flight, Array<{ at: Point; written: number; taper: number }>>();

function inkSpotsOf(flight: Flight) {
  const known = inkSpots.get(flight);
  if (known) return known;
  const { from, to } = flight.ink!;
  const lift = inkLift(flight.scene);
  const spots = [];
  for (let distance = from; distance <= to + lift; distance += 4) {
    spots.push({
      at: flight.track.at(distance),
      written: timeAt(flight, distance),
      taper: Math.min(1, (distance - from) / 10 + 0.35) * clamp((to + lift - distance) / lift, 0, 1),
    });
  }
  inkSpots.set(flight, spots);
  return spots;
}

export interface TrailDot {
  x: number;
  y: number;
  opacity: number;
}

/**
 * The dotted trail from the nib's tip. Dots fade the further behind the bee they
 * are, and once it has landed or left they catch up with where it went.
 */
export function trailAt(flight: Flight, ms: number): TrailDot[] {
  if (flight.kind === "underlines") return [];
  const { phone } = flight.scene;
  const tail = phone ? 330 : 900;
  const fading = phone ? 90 : 200;
  const { dots, tipAlong } = trailOf(flight);
  const along = tipAlong[Math.min(Math.floor(ms / TRAIL_STEP_MS), tipAlong.length - 1)]!;
  const after = clamp((ms - flight.duration) / TRAIL_CATCHES_UP_MS, 0, 1);
  const from = along - tail + (tail + 60) * smooth(after);
  return dots
    .filter((dot) => dot.along < along - 4)
    .map((dot) => ({ ...dot.at, opacity: clamp((dot.along - from) / fading, 0, 1) * (1 - 0.4 * after) }))
    .filter((dot) => dot.opacity > 0);
}

const TRAIL_STEP_MS = 8;
const trails = new WeakMap<Flight, { dots: Array<{ at: Point; along: number }>; tipAlong: number[] }>();

/** Where the nib's tip has been, every few milliseconds, and a dot at every gap along that. */
function trailOf(flight: Flight) {
  const known = trails.get(flight);
  if (known) return known;
  const gap = flight.scene.phone ? 9 : 13;
  const dots: Array<{ at: Point; along: number }> = [];
  const tipAlong = [0];
  let previous = onPage(poseAt(flight, 0), flight.scene.beeScale, NIB_TIP);
  let next = 0;
  for (let t = TRAIL_STEP_MS; t <= flight.duration; t += TRAIL_STEP_MS) {
    const tip = onPage(poseAt(flight, t), flight.scene.beeScale, NIB_TIP);
    const along = tipAlong.at(-1)! + distanceBetween(previous, tip);
    tipAlong.push(along);
    previous = tip;
    for (; next <= along; next += gap) dots.push({ at: tip, along: next });
  }
  const trail = { dots, tipAlong };
  trails.set(flight, trail);
  return trail;
}

/** How far round the bee its reach has spread: the old page goes, and the new one comes, inside it. */
export function reachAt(flight: Flight, ms: number): number {
  const { screen, phone } = flight.scene;
  const share = clamp(ms / flight.duration, 0, 1);
  const widening = smooth(clamp((share - 0.06) / 0.62, 0, 1)) ** 1.5;
  return (phone ? 60 : 110) + Math.hypot(screen.width, screen.height) * widening;
}

/** How far the blue panel is from its first shape to its second. */
export function panelShareAt(flight: Flight, ms: number): number {
  return smooth(clamp((ms / flight.duration - 0.04) / 0.5, 0, 1));
}

/**
 * The letter the bee lands on: the last, or the one before when that is taller,
 * so that the bee hides no letter. `inkTops` is how far above the baseline each
 * letter's ink reaches, as a share of the type size.
 */
export function landingLetter(inkTops: readonly number[]): number {
  const last = inkTops.length - 1;
  if (last < 1) return last;
  return inkTops[last - 1]! > inkTops[last]! + 0.06 ? last - 1 : last;
}

function mix(a: Point, b: Point, share: number): Point {
  return { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
}
