import { NIB_TIP, type BeeLegs } from "../bee/Bee.tsx";
import { type Drawing, dotted, inked, type InkSpot, type PenLine, type TrailDot } from "./drawing.ts";
import { clamp, Course, type Point, smooth, Track } from "./track.ts";

const FLIGHTS = ["lands", "underlines", "crosses"] as const;

export type FlightKind = (typeof FLIGHTS)[number];

export function chooseFlight(random: () => number): FlightKind {
  return FLIGHTS[Math.floor(random() * FLIGHTS.length)]!;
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
const BEE_MIDDLE: Point = { x: -8, y: -38 };

const DURATION_MS: Record<"phone" | "computer", Record<FlightKind, number>> = {
  computer: { lands: 3400, underlines: 3440, crosses: 3200 },
  phone: { lands: 2600, underlines: 2670, crosses: 2700 },
};

/** The phone's keyboard opens with the answer box, and takes about the bottom 45% of the screen. */
export function keyboardTop(scene: Scene): number {
  return scene.screen.y + scene.screen.height * 0.55;
}

export function planFlight(kind: FlightKind, scene: Scene): Flight {
  const course = COURSES[kind](scene);
  const track = course.track();
  const durationMs = DURATION_MS[scene.phone ? "phone" : "computer"][kind];
  const line = penLine(track, durationMs, PACES[kind](course, track.length, durationMs));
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

type Mark = "loop" | "after loop" | "word" | "past word";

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

function nibOverFeet({ takeoff, beeScale }: Scene): Point {
  return { x: takeoff.x + NIB_TIP.x * beeScale, y: takeoff.y + NIB_TIP.y * beeScale };
}

/** The landing and crossing paths are laid out for the bee's middle; this moves them onto its nib. */
function nibFromMiddle({ beeScale }: Scene): Point {
  return { x: (NIB_TIP.x - BEE_MIDDLE.x) * beeScale, y: (NIB_TIP.y - BEE_MIDDLE.y) * beeScale };
}

/** Where the nib is with the bee standing on its letter. Every landing comes in heading left, so it faces left. */
function nibOnPerch({ perch, beeScale }: Scene): Point {
  return { x: perch.x - NIB_TIP.x * beeScale, y: perch.y + NIB_TIP.y * beeScale };
}

/** A shallow climb to a loop beyond the word, round it, and a long level glide back onto the perch. */
function landingLoop(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const end = nibOnPerch(scene);
  const y = word.y + word.height * 0.98 + lead.y + 34;
  const loopAt = Math.min(word.x + word.width + 120, screen.x + screen.width - 260) + lead.x;
  const radius = 64;
  return new Course<Mark>(start)
    .curve({ x: start.x + 120, y: start.y - 26 }, { x: loopAt - 140, y }, { x: loopAt, y })
    .mark("loop")
    .loop(radius * 2, radius * 1.8, 12)
    .mark("after loop")
    .curve({ x: loopAt + radius * 3.4, y }, { x: end.x + 240, y: end.y - 22 }, end);
}

/** A phone has no room for a loop: a shallow climb under the word, up round the right of it, and a long level glide onto the perch. */
function landingSweep(scene: Scene): Course<Mark> {
  const { word, screen } = scene;
  const start = nibOverFeet(scene);
  const lead = nibFromMiddle(scene);
  const end = nibOnPerch(scene);
  const right = word.x + lead.x + word.width;
  const edge = screen.x + screen.width;
  const turn = { x: Math.min(right + 110, edge - 40), y: Math.min(start.y - 30, word.y + word.height + 30 + lead.y, keyboardTop(scene) - 60) };
  const climb = { x: 0.5, y: -0.866 };
  return new Course<Mark>(start)
    .curve({ x: start.x + 70, y: start.y - 16 }, towards(turn, climb, -50), turn)
    .curve(towards(turn, climb, 90), { x: Math.min(end.x + 110, edge + 30), y: end.y - 16 }, end);
}

function towards(from: Point, direction: Point, by: number): Point {
  return { x: from.x + direction.x * by, y: from.y + direction.y * by };
}

/** The nib's tip, in along the word, writing as it goes, and away off the right of the screen. */
function underline(scene: Scene): Course<Mark> {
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

const PACES: Record<FlightKind, (course: Course<Mark>, length: number, durationMs: number) => (share: number) => number> = {
  lands: () =>
    paceThrough([
      [0, 0],
      [0.05, 1],
      [0.45, 1],
      [0.75, 0.42],
      [0.88, 0.42],
      [1, 0],
    ]),
  crosses: () => (t) => 0.35 * t + 0.65 * smooth(t),
  underlines: writingSteadily,
};

/** A time and the speed at it, in any units the flight's knots share. */
type Knot = readonly [time: number, speed: number];

/** The share of the distance flown by each share of the time, with the speed eased from each knot to the next. */
function paceThrough(knots: readonly Knot[]): (share: number) => number {
  const flownBy = (time: number) => {
    let flown = 0;
    for (let i = 1; i < knots.length; i++) {
      const [from, va] = knots[i - 1]!;
      const [to, vb] = knots[i]!;
      if (to === from) continue;
      const u = clamp((time - from) / (to - from), 0, 1);
      flown += (to - from) * (va * u + (vb - va) * (u ** 3 - u ** 4 / 2));
    }
    return flown;
  };
  const [start] = knots[0]!;
  const [end] = knots.at(-1)!;
  const whole = flownBy(end);
  return (share) => flownBy(start + share * (end - start)) / whole;
}

const PUSH_OFF = { startShare: 0.35, ms: 80 };
const INTO_WRITING_MS = 130;
const OUT_OF_WRITING_MS = 400;

/**
 * Pushes off already moving, cruises, and eases into one steady speed exactly as the nib reaches the word,
 * writes at it, then eases to whatever speed takes it off the screen as the flight ends.
 */
function writingSteadily(course: Course<Mark>, length: number, durationMs: number): (share: number) => number {
  const runIn = course.marked("word");
  const pastWord = course.marked("past word");
  const writesFrom = 0.142 * durationMs;
  const writesTo = writesFrom + 0.228 * durationMs;
  const writing = (pastWord - runIn) / (writesTo - writesFrom);
  const cruisesTo = writesFrom - INTO_WRITING_MS;
  const cruise =
    (runIn - (writing * INTO_WRITING_MS) / 2) /
    ((PUSH_OFF.ms * (1 + PUSH_OFF.startShare)) / 2 + cruisesTo - PUSH_OFF.ms + INTO_WRITING_MS / 2);
  const leavesFrom = writesTo + OUT_OF_WRITING_MS;
  const leaving = (length - pastWord - (writing * OUT_OF_WRITING_MS) / 2) / (OUT_OF_WRITING_MS / 2 + durationMs - leavesFrom);
  return paceThrough([
    [0, PUSH_OFF.startShare * cruise],
    [PUSH_OFF.ms, cruise],
    [cruisesTo, cruise],
    [writesFrom, writing],
    [writesTo, writing],
    [leavesFrom, leaving],
    [durationMs, leaving],
  ]);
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

/** Upright on the start gate, leaning into the flight over its first stretch of distance, so the body never turns about a nib that is still. */
function leaningIn(flight: FlightMotion, distance: number): number {
  return smooth(clamp(distance / (flight.scene.phone ? 85 : 130), 0, 1));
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

export function poseAt(flight: FlightMotion, ms: number): Pose {
  const distance = flight.alongAt(ms);
  const settle = settling(flight, distance);
  const horizontalScale = horizontalScaleAt(flight, ms);
  const flown = ms >= flight.durationMs;
  const beating = settle < 0.95;
  return {
    at: flight.track.at(distance),
    holds: NIB_TIP,
    tilt: tiltAt(flight, distance, horizontalScale) * leaningIn(flight, distance) * (1 - settle),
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
function inkLift(scene: Scene): number {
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
