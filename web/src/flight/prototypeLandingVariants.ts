// PROTOTYPE, throwaway, never merge: new landing motions for the user to compare on the start gate.
import { clamp, Course, type Point, smooth } from "./track.ts";
import { DURATION_MS, keyboardTop, nibFromMiddle, nibOnPerch, nibOverFeet, type FlightMotion, type Mark, type Scene } from "./flightPlan.ts";
import type { MotionVariant } from "./prototypeMotion.ts";

/** A pace from a speed profile over the flight's time share, so the speed can be drawn rather than its integral. */
function paceFromSpeed(speed: (share: number) => number, samples = 2000): (share: number) => number {
  const travelled = [0];
  for (let i = 1; i <= samples; i++) travelled.push(travelled[i - 1]! + (speed((i - 0.5) / samples) / samples));
  const whole = travelled[samples]!;
  return (t) => {
    const at = clamp(t, 0, 1) * samples;
    const i = Math.min(samples - 1, Math.floor(at));
    return (travelled[i]! + (travelled[i + 1]! - travelled[i]!) * (at - i)) / whole;
  };
}

const rising = (from: number, to: number, t: number) => smooth(clamp((t - from) / (to - from), 0, 1));

/** B: up to speed in the first twentieth of the flight, then a long, even braking that starts before halfway. */
function pushOffBrakeEarly(t: number): number {
  const braking = clamp((t - 0.42) / 0.58, 0, 1);
  return rising(0, 0.05, t) * (1 - braking ** 2 * (2 - braking));
}

/** The lean grows with the distance flown, so the body never turns about a nib that is standing still. */
function leanWithDistance(tilt: number, ms: number, flight: FlightMotion): number {
  const reach = 180 * flight.scene.beeScale;
  return tilt * smooth(clamp(flight.alongAt(ms) / reach, 0, 1));
}

/** C: up to speed at once, cruise, ease down to a slow approach speed, and touch down from it. */
function glideIn(t: number): number {
  const approach = 0.42;
  const slowing = 1 - (1 - approach) * rising(0.45, 0.75, t);
  return rising(0, 0.05, t) * slowing * (1 - rising(0.88, 1, t));
}

/** C's shape with its stages movable: `approach` is the glide's speed as a share of the cruise's. */
function glideShape(approach: number, slowsFrom: number, glidesFrom: number, touchesFrom: number): (t: number) => number {
  return (t) => rising(0, 0.05, t) * (1 - (1 - approach) * rising(slowsFrom, glidesFrom, t)) * (1 - rising(touchesFrom, 1, t));
}

function towards(from: Point, direction: Point, by: number): Point {
  return { x: from.x + direction.x * by, y: from.y + direction.y * by };
}

/** C on a phone: a shallow climb under the word, up round the right of it, and a long level glide onto the perch. */
function shallowSweep(scene: Scene): Course<Mark> {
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

/** C on a computer: a shallow climb to the loop, the loop, and a long level glide onto the perch. */
function shallowLoop(scene: Scene): Course<Mark> {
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

/** D: a quick push-off and a long, steadily easing arrival, flown over a little more time. */
function easingBell(t: number): number {
  return Math.sqrt(t) * (1 - t) ** 0.9;
}

const TURN_MS = 260;

function settlingAt(flight: FlightMotion, distance: number): number {
  return smooth(clamp((distance / flight.track.length - 0.9) / 0.1, 0, 1));
}

function horizontalScaleAt(flight: FlightMotion, ms: number): number {
  if (flight.turnsRoundMs === null) return 1;
  return 1 - 2 * smooth(clamp((ms - flight.turnsRoundMs) / TURN_MS, 0, 1));
}

/** The flight's own tilt, as flightPlan's tiltAt and settling give it, with a nose-up flare added as it comes in to land. */
function pitchAt(flight: FlightMotion, ms: number): number {
  if (ms <= 0) return 0;
  const distance = flight.alongAt(ms);
  const share = distance / flight.track.length;
  const facing = horizontalScaleAt(flight, ms);
  const heading = flight.track.heading(distance, 26);
  const level = facing * heading.y * 26;
  let tilt = level;
  if (flight.loop) {
    const { from, to } = flight.loop;
    const inside = smooth(clamp((distance - from) / 60, 0, 1)) * smooth(clamp((to - distance) / 60, 0, 1));
    tilt = level + ((Math.atan2(heading.y, heading.x) * 180) / Math.PI - level) * inside;
  }
  const flare = 10 * rising(0.8, 0.93, share);
  return (tilt - facing * flare) * (1 - settlingAt(flight, distance));
}

/** D's lean trails the flight's pitch by a fraction of a second, averaged as directions so the loop's half-turn survives. */
function trailingPitch(_tilt: number, ms: number, flight: FlightMotion): number {
  const window = Math.min(420, flight.durationMs - ms);
  const taps = Math.max(1, Math.round(window / 16));
  let x = 0;
  let y = 0;
  for (let k = 0; k < taps; k++) {
    const turn = (pitchAt(flight, ms - (k * window) / taps) * Math.PI) / 180;
    x += Math.cos(turn);
    y += Math.sin(turn);
  }
  return (Math.atan2(y, x) * 180) / Math.PI;
}

const lengthened = (by: number) => (scene: Scene) => Math.round(DURATION_MS[scene.phone ? "phone" : "computer"].lands * by);

export const LANDING_VARIANTS: MotionVariant[] = [
  { key: "B", name: "push off, brake early, lean as it goes", pace: () => paceFromSpeed(pushOffBrakeEarly), tilt: leanWithDistance },
  {
    key: "C",
    name: "shallow climb, slow glide in",
    course: (scene) => (scene.phone ? shallowSweep(scene) : shallowLoop(scene)),
    pace: () => paceFromSpeed(glideIn),
    durationMs: lengthened(1.08),
  },
  {
    key: "C2",
    name: "C, at the live length",
    course: (scene) => (scene.phone ? shallowSweep(scene) : shallowLoop(scene)),
    pace: () => paceFromSpeed(glideIn),
  },
  {
    key: "C3",
    name: "C, faster glide, short touch-down",
    course: (scene) => (scene.phone ? shallowSweep(scene) : shallowLoop(scene)),
    pace: () => paceFromSpeed(glideShape(0.65, 0.5, 0.75, 0.93)),
  },
  {
    key: "C4",
    name: "C, quicker cruise, same glide",
    course: (scene) => (scene.phone ? shallowSweep(scene) : shallowLoop(scene)),
    pace: () => paceFromSpeed(glideShape(0.35, 0.38, 0.66, 0.86)),
  },
  { key: "D", name: "smoothed lean, flare to land", pace: () => paceFromSpeed(easingBell), durationMs: lengthened(1.12), tilt: trailingPitch },
];
