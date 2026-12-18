// PROTOTYPE, throwaway, never merge: new underline motions for the user to compare on the start gate.
import type { MotionVariant } from "./prototypeMotion.ts";
import { DURATION_MS, nibOverFeet, underline, type FlightMotion, type Mark, type Scene } from "./flightPlan.ts";
import { clamp, Course, smooth } from "./track.ts";

/** A pace is handed only the course, so each course is filed here against the scene it was laid out for. */
const sceneOfCourse = new WeakMap<Course<Mark>, Scene>();

function filed(lay: (scene: Scene) => Course<Mark>): (scene: Scene) => Course<Mark> {
  return (scene) => {
    const course = lay(scene);
    sceneOfCourse.set(course, scene);
    return course;
  };
}

function durationOf(scene: Scene): number {
  return DURATION_MS[scene.phone ? "phone" : "computer"].underlines;
}

/** Speeds in px per ms at moments in ms, eased between them; the last knot is the end of the flight. */
type Knot = readonly [ms: number, speed: number];

function knotPace(knots: readonly Knot[]): (share: number) => number {
  const flownBy = (ms: number) => {
    let flown = 0;
    for (let i = 1; i < knots.length; i++) {
      const [from, va] = knots[i - 1]!;
      const [to, vb] = knots[i]!;
      if (to === from) continue;
      const u = clamp((ms - from) / (to - from), 0, 1);
      flown += (to - from) * (va * u + (vb - va) * (u ** 3 - u ** 4 / 2));
    }
    return flown;
  };
  const end = knots.at(-1)![0];
  const whole = flownBy(end);
  return (share) => flownBy(share * end) / whole;
}

interface Stretches {
  scene: Scene;
  durationMs: number;
  runIn: number;
  writing: number;
  exit: number;
}

function stretchesOf(course: Course<Mark>, length: number): Stretches {
  const scene = sceneOfCourse.get(course)!;
  const runIn = course.marked("word");
  const writing = course.marked("past word") - runIn;
  return { scene, durationMs: durationOf(scene), runIn, writing, exit: length - runIn - writing };
}

/** From the end of the writing, easing over `easeMs` to whatever steady speed covers the rest of the track. */
function leaving({ durationMs, exit }: Stretches, writingEndsMs: number, writingSpeed: number, easeMs = 400): Knot[] {
  const speed = (exit - (writingSpeed * easeMs) / 2) / (easeMs / 2 + durationMs - writingEndsMs - easeMs);
  return [[writingEndsMs, writingSpeed], [writingEndsMs + easeMs, speed], [durationMs, speed]];
}

interface Wave {
  humpWidth: { phone: number; computer: number };
  depth: { phone: number; computer: number };
}

const LIVE_WAVE: Wave = { humpWidth: { phone: 38, computer: 88 }, depth: { phone: 7, computer: 11 } };

function device(scene: Scene): "phone" | "computer" {
  return scene.phone ? "phone" : "computer";
}

/** Under the word in waves and away off the right of the screen, as the live underline does. */
function writeAndLeave(course: Course<Mark>, scene: Scene, wave = LIVE_WAVE): Course<Mark> {
  const { word, screen, phone } = scene;
  const y = scene.underlineY;
  const right = word.x + word.width;
  const edge = screen.x + screen.width;
  const humps = Math.max(2, Math.round(word.width / wave.humpWidth[device(scene)]));
  course.mark("word").wave(right, humps, wave.depth[device(scene)]).mark("past word");
  if (phone) return course.curve({ x: right + Math.max(60, (edge - right) * 0.45), y }, { x: edge - 30, y: y - 40 }, { x: edge + 60, y: y - 120 });
  return course
    .curve({ x: right + 130, y }, { x: right + 250, y: y - 10 }, { x: right + 330, y: y - 70 })
    .curve({ x: right + 410, y: y - 130 }, { x: edge - 120, y: word.y - 60 }, { x: edge + 90, y: word.y - 90 });
}

function leanedByDistance(px: { phone: number; computer: number }) {
  return (tilt: number, ms: number, flight: FlightMotion) =>
    tilt * smooth(clamp(flight.alongAt(ms) / px[flight.scene.phone ? "phone" : "computer"], 0, 1));
}

interface PushOff {
  /** The share of its cruising speed it leaves the gate at. */
  startShare: number;
  /** How long it takes to reach its cruising speed. */
  pushMs: number;
  /** How long before the word it starts easing to the writing speed; null eases all the way from the push. */
  easeMs: number | null;
  /** The share of the flight by which it reaches the word. */
  writesFrom: number;
}

/** Leaves the gate already moving, reaches its cruise within `pushMs`, eases into a steady writing speed, and writes for a quarter of the flight. */
function pushingOff({ startShare, pushMs, easeMs, writesFrom: share }: PushOff) {
  return (course: Course<Mark>, length: number): ((share: number) => number) => {
    const stretches = stretchesOf(course, length);
    const { durationMs, runIn, writing } = stretches;
    const writesFrom = share * durationMs;
    const writesTo = writesFrom + 0.25 * durationMs;
    const writingSpeed = writing / (writesTo - writesFrom);
    const ease = easeMs ?? writesFrom - pushMs;
    const cruise = (runIn - (writingSpeed * ease) / 2) / ((pushMs * (1 + startShare)) / 2 + writesFrom - pushMs - ease / 2);
    return knotPace([
      [0, startShare * cruise],
      [pushMs, cruise],
      [writesFrom - ease, cruise],
      [writesFrom, writingSpeed],
      ...leaving(stretches, writesTo, writingSpeed),
    ]);
  };
}

/** Bézier control distance that makes a quarter turn round. */
const QUARTER_ROUND = 0.5523;

/** C: leaves the gate heading straight up, steps across as it climbs, and rolls one round quarter turn into the line. */
function climbAndRoll(scene: Scene): Course<Mark> {
  const { word, phone } = scene;
  const start = nibOverFeet(scene);
  const y = scene.underlineY;
  const radius = phone ? 22 : 32;
  const rollFrom = { x: word.x - radius, y: y + radius };
  const climb = start.y - rollFrom.y;
  const course = new Course<Mark>(start)
    .curve({ x: start.x, y: start.y - climb * 0.2 }, { x: rollFrom.x, y: rollFrom.y + climb * 0.2 }, rollFrom)
    .curve({ x: rollFrom.x, y: rollFrom.y - QUARTER_ROUND * radius }, { x: word.x - QUARTER_ROUND * radius, y }, { x: word.x, y });
  return writeAndLeave(course, scene);
}

function tiltOverWiderReach(_tilt: number, ms: number, flight: FlightMotion): number {
  const along = flight.alongAt(ms);
  const level = -8 + flight.track.heading(along, flight.scene.phone ? 70 : 100).y * 24;
  return level * smooth(clamp(along / (flight.scene.phone ? 85 : 130), 0, 1));
}

/** D: stays upright while it climbs, and tips into its flying tilt only as its heading comes round to level. */
function uprightUntilLevel(tilt: number, ms: number, flight: FlightMotion): number {
  const heading = flight.track.heading(flight.alongAt(ms), flight.scene.phone ? 80 : 120);
  return tilt * smooth(clamp(heading.x, 0, 1));
}

const B_PUSH: PushOff = { startShare: 0.35, pushMs: 80, easeMs: 130, writesFrom: 0.135 };

/** The live underline's run-in, which B flies. */
function liveRunIn(scene: Scene): Course<Mark> {
  const { word, phone } = scene;
  const start = nibOverFeet(scene);
  const y = scene.underlineY;
  return new Course<Mark>(start).curve({ x: start.x - (phone ? 32 : 24), y: start.y - (phone ? 45 : 44) }, { x: word.x - (phone ? 30 : 80), y }, { x: word.x, y });
}

function liveUnderline(scene: Scene): Course<Mark> {
  return writeAndLeave(liveRunIn(scene), scene);
}

/** Must match the spacing of the spots `inked` lays along the line. */
const INK_SPOT_PX = 4;
const FRAME_60HZ_MS = 1000 / 60;
const LEAVING_EASE_MS = 400;

interface QuickWriting {
  writingSpeed: (scene: Scene, bWritingSpeed: number) => number;
  /** "B's writing speed" ends the flight early enough that the bee leaves no slower than B wrote; "B's exit" ends it once it has left as B leaves. */
  leavesAt: "full length" | "B's writing speed" | "B's exit";
}

/** A whole number of spots, so that the ink's head grows by the same length on every 60Hz frame. */
function spotsPerFrame(spots: { phone: number; computer: number }): QuickWriting["writingSpeed"] {
  return (scene) => (spots[device(scene)] * INK_SPOT_PX) / FRAME_60HZ_MS;
}

interface WritingPlan {
  knots: Knot[];
  durationMs: number;
}

/** B's push-off and cruise unchanged; only its last 130ms ease to the new writing speed instead of B's. */
function planWriting({ writingSpeed: speedFor, leavesAt }: QuickWriting, course: Course<Mark>, length: number, scene: Scene): WritingPlan {
  const { startShare, pushMs, easeMs } = B_PUSH;
  const liveMs = durationOf(scene);
  const runIn = course.marked("word");
  const writing = course.marked("past word") - runIn;
  const exit = length - runIn - writing;
  const bWritesFrom = B_PUSH.writesFrom * liveMs;
  const live = filed(liveUnderline)(scene);
  const bStretches = stretchesOf(live, live.track().length);
  const bWritingSpeed = bStretches.writing / (0.25 * liveMs);
  const cruise = (runIn - (bWritingSpeed * easeMs!) / 2) / ((pushMs * (1 + startShare)) / 2 + bWritesFrom - pushMs - easeMs! / 2);
  const writingSpeed = speedFor(scene, bWritingSpeed);
  const holdMs = (runIn - (cruise * pushMs * (1 + startShare)) / 2 - (easeMs! * (cruise + writingSpeed)) / 2) / cruise;
  const writesFrom = pushMs + holdMs + easeMs!;
  const writesTo = writesFrom + writing / writingSpeed;
  const leavingSpeed = leavesAt === "B's exit" ? leaving(bStretches, bWritesFrom + 0.25 * liveMs, bWritingSpeed)[1]![1] : bWritingSpeed;
  const durationMs =
    leavesAt === "full length" ? liveMs : writesTo + LEAVING_EASE_MS + (exit - (LEAVING_EASE_MS * (writingSpeed + leavingSpeed)) / 2) / leavingSpeed;
  const knots: Knot[] = [
    [0, startShare * cruise],
    [pushMs, cruise],
    [pushMs + holdMs, cruise],
    [writesFrom, writingSpeed],
    ...leaving({ scene, durationMs, runIn, writing, exit }, writesTo, writingSpeed, LEAVING_EASE_MS),
  ];
  return { knots, durationMs };
}

function quickWriting(lay: (scene: Scene) => Course<Mark>, writing: QuickWriting): Pick<MotionVariant, "course" | "pace" | "durationMs"> {
  return {
    course: filed(lay),
    durationMs: (scene) => {
      const course = lay(scene);
      return planWriting(writing, course, course.track().length, scene).durationMs;
    },
    pace: (course, length) => knotPace(planWriting(writing, course, length, sceneOfCourse.get(course)!).knots),
  };
}

const B_LEAN = leanedByDistance({ phone: 85, computer: 130 });

export const UNDERLINE_VARIANTS: MotionVariant[] = [
  {
    key: "B",
    name: "quick push-off, lean as it moves",
    course: filed(underline),
    pace: pushingOff(B_PUSH),
    tilt: B_LEAN,
  },
  {
    key: "B2",
    name: "B, ink head steady every frame",
    ...quickWriting(liveUnderline, { writingSpeed: spotsPerFrame({ phone: 1, computer: 2 }), leavesAt: "full length" }),
    tilt: B_LEAN,
  },
  {
    key: "B3",
    name: "B, writing twice as fast",
    ...quickWriting(liveUnderline, { writingSpeed: spotsPerFrame({ phone: 2, computer: 3 }), leavesAt: "B's writing speed" }),
    tilt: B_LEAN,
  },
  {
    key: "B4",
    name: "B, twice as fast, wide shallow wave",
    ...quickWriting((scene) => writeAndLeave(liveRunIn(scene), scene, { humpWidth: { phone: 70, computer: 160 }, depth: { phone: 4, computer: 7 } }), {
      writingSpeed: spotsPerFrame({ phone: 2, computer: 3 }),
      leavesAt: "B's writing speed",
    }),
    tilt: B_LEAN,
  },
  {
    key: "B5",
    name: "B, writing a little faster",
    ...quickWriting(underline, { writingSpeed: (_scene, bWritingSpeed) => 1.15 * bWritingSpeed, leavesAt: "B's exit" }),
    tilt: B_LEAN,
  },
  {
    key: "C",
    name: "climb straight up, roll into line",
    course: filed(climbAndRoll),
    pace: pushingOff({ startShare: 0.4, pushMs: 100, easeMs: null, writesFrom: 0.15 }),
    tilt: tiltOverWiderReach,
  },
  {
    key: "D",
    name: "hop up upright, tip into the line",
    course: filed(underline),
    pace: pushingOff({ startShare: 0.3, pushMs: 90, easeMs: null, writesFrom: 0.135 }),
    tilt: uprightUntilLevel,
  },
];
