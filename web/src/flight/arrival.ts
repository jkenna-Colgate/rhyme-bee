import { useLayoutEffect, type RefObject } from "react";
import { BEE_FRAME } from "../bee/Bee.tsx";
import { INK } from "../palette.ts";
import {
  beeAt,
  chooseFlight,
  LETTER_RISE_MS,
  panelShareAt,
  planFlight,
  poseAt,
  reachAt,
  type Box,
  type Flight,
  type FlightKind,
  type Pose,
  type Scene,
} from "./flightPlan.ts";
import { fontOf, letterInk } from "./letterInk.ts";
import { clamp, distanceBetween, lerp, type Point, smooth } from "./track.ts";

/** The start gate as it was at the tap, for the bee to fly out of once the page has changed. */
export interface GateAtTap {
  copy: HTMLElement;
  box: Box;
  bee: SVGSVGElement;
  takeoff: Point;
  screen: Box;
  beeScale: number;
}

export type Departure = { flight: FlightKind; gate: GateAtTap } | { flight: "none" };

const NO_FLIGHT: Departure = { flight: "none" };

/** Whether the bee ends up standing on the Seed Word. */
export function perches(departure: Departure | null): boolean {
  return departure !== null && (departure.flight === "none" || departure.flight === "lands");
}

/** Called from the start tap, after the Seed Word has been spoken. Never throws. */
export function takeOff(
  gate: HTMLElement | null,
  { random = Math.random, reducedMotion = prefersReducedMotion() } = {},
): Departure {
  if (reducedMotion || !gate) return NO_FLIGHT;
  try {
    const bee = gate.querySelector<SVGSVGElement>(".perch__bee");
    const feet = gate.querySelector(".perch");
    if (!bee || !feet) return NO_FLIGHT;
    const screen = screenBox();
    const box = pageBox(gate.getBoundingClientRect());
    const takeoff = pageBox(feet.getBoundingClientRect());
    const copy = gate.cloneNode(true) as HTMLElement;
    copy.querySelector(".perch")?.remove();
    return {
      flight: chooseFlight(random),
      gate: {
        copy,
        box,
        bee: bee.cloneNode(true) as SVGSVGElement,
        takeoff,
        screen,
        beeScale: bee.getBoundingClientRect().width / BEE_FRAME.width,
      },
    };
  } catch {
    return NO_FLIGHT;
  }
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Flies the bee into the playing page that `page` holds, once per departure. */
export function useArrival(departure: Departure | null, page: RefObject<HTMLElement>): void {
  useLayoutEffect(() => {
    if (!departure || !page.current) return;
    return arrive(departure, page.current);
  }, [departure, page]);
}

/** The parts of the playing page that come as the bee passes, other than the Seed Word's letters. */
const ARRIVING = [
  ".masthead__feedback",
  ".seed__said",
  ".entry",
  ".rank-line",
  ".puzzle__words > *",
  ".ladder__title",
  ".ladder li",
  ".puzzle__foot",
].join(", ");

const GOES_MS = 360;
const COMES_MS = 360;
const DIP_MS = 420;

/**
 * Plays the flight over a page that is already complete, and returns the way to stop it.
 * Everything it hides it puts back, so a flight stopped at any moment leaves the page whole.
 */
export function arrive(departure: Departure, page: HTMLElement): () => void {
  if (departure.flight === "none") return () => {};
  const { flight: kind, gate } = departure;
  const changes = new PageChanges();
  let frame = 0;
  let stopped = false;
  const overlay = document.createElement("div");

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    removeEventListener("resize", onResize);
    document.removeEventListener("visibilitychange", onHidden);
    overlay.remove();
    changes.undo();
  };
  // Only the width: a phone's keyboard opening with the answer box changes the height alone.
  const onResize = () => {
    if (innerWidth !== gate.screen.width) stop();
  };
  const onHidden = () => {
    if (document.visibilityState === "hidden") stop();
  };

  try {
    const parts = findParts(page);
    const flight = planFlight(kind, measureScene(gate, parts));
    const stage = buildStage(overlay, gate, flight);
    document.body.append(overlay);
    const going = gateWords(stage.gate).map(pieceOf);
    const coming = parts.arriving.map(pieceOf);
    const letters = parts.letters.map((letter, i) => ({ ...pieceOf(letter), startedMs: flight.letterRisesMs[i]! }));
    const finalPanel = pageBox(parts.panel.getBoundingClientRect());

    for (const { element } of coming) {
      changes.style(element, "opacity", "0");
      changes.keep(element, "transform");
    }
    for (const letter of parts.letters) {
      changes.style(letter, "opacity", "0");
      changes.keep(letter, "top");
    }
    if (parts.perch) {
      changes.style(parts.perch, "visibility", "hidden");
      changes.keep(parts.perch, "transform");
    }
    changes.addClassName(parts.panel, "panel--arriving");
    changes.keep(parts.panel, ...SKY_PROPERTIES);
    changes.addClassName(page, "arriving");

    const draw = (ms: number) => {
      const pose = poseAt(flight, ms);
      const bee = beeAt(flight, pose);
      const sky = mixBoxes(gate.box, finalPanel, panelShareAt(flight, ms));
      placeSky(parts.panel, finalPanel, sky);
      if (ms > flight.durationMs * 0.55) changes.removeClassName(page, "arriving");

      const reach = reachAt(flight, ms);
      for (const piece of coming) {
        const passed = distanceBetween(piece.anchor, bee) < reach - 70;
        if (piece.startedMs === null && passed && !stillUnder(sky, finalPanel, piece.box)) piece.startedMs = ms;
        if (piece.startedMs !== null) come(piece.element, ms - piece.startedMs);
      }
      for (const letter of letters) rise(letter.element, ms - letter.startedMs);
      const arriving = [...coming, ...letters].filter(
        (piece) => piece.startedMs !== null && piece.startedMs <= ms + GOES_MS / 2,
      );
      for (const piece of going) {
        const near = distanceFlattened(piece.anchor, bee) < reach + 40;
        const inTheWay = arriving.some((other) => overlap(other.box, piece.box));
        if (piece.startedMs === null && (near || inTheWay)) piece.startedMs = ms;
        if (piece.startedMs !== null) leave(piece, bee, ms - piece.startedMs);
      }

      showBee(stage.bee, pose, flight, parts, ms);
      stage.paint(ms);
    };

    const start = performance.now();
    const step = (now: number) => {
      if (stopped) return;
      try {
        const ms = now - start;
        draw(ms);
        if (ms >= flight.endsMs) stop();
        else frame = requestAnimationFrame(step);
      } catch {
        stop();
      }
    };
    addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onHidden);
    draw(0);
    frame = requestAnimationFrame(step);
  } catch {
    stop();
  }
  return stop;
}

/** Inline changes to the page, kept so that each can be put back as it was. */
class PageChanges {
  private readonly undos: Array<() => void> = [];

  style(element: HTMLElement, property: string, value: string) {
    this.keep(element, property);
    element.style.setProperty(property, value);
  }

  /** Puts `properties` back to what they are now, whatever is done to them in between. */
  keep(element: HTMLElement, ...properties: string[]) {
    for (const property of properties) {
      const was = element.style.getPropertyValue(property);
      this.undos.push(() => {
        if (was) element.style.setProperty(property, was);
        else element.style.removeProperty(property);
      });
    }
  }

  addClassName(element: Element, name: string) {
    if (element.classList.contains(name)) return;
    element.classList.add(name);
    this.undos.push(() => element.classList.remove(name));
  }

  removeClassName(element: Element, name: string) {
    if (!element.classList.contains(name)) return;
    element.classList.remove(name);
    this.undos.push(() => element.classList.add(name));
  }

  undo() {
    for (const undo of this.undos.splice(0).reverse()) undo();
  }
}

interface Parts {
  panel: HTMLElement;
  letters: HTMLElement[];
  perch: HTMLElement | null;
  arriving: HTMLElement[];
}

function findParts(page: HTMLElement): Parts {
  const panel = page.querySelector<HTMLElement>(".panel--play");
  const letters = [...page.querySelectorAll<HTMLElement>(".seed__letter")];
  if (!panel || letters.length === 0) throw new Error("No playing page to fly into");
  return {
    panel,
    letters,
    perch: page.querySelector<HTMLElement>(".seed__word .perch"),
    arriving: [...page.querySelectorAll<HTMLElement>(ARRIVING)],
  };
}

/** Must match the 760px breakpoint in styles.css, where a phone's layout changes to a computer's. */
const COMPUTER_WIDTH = 760;

function measureScene(gate: GateAtTap, parts: Parts): Scene {
  const letters = parts.letters.map((letter) => pageBox(letter.getBoundingClientRect()));
  const word = letters.reduce(unionOf);
  const perch = parts.perch ? pageBox(parts.perch.getBoundingClientRect()) : { x: word.x + word.width, y: word.y };
  return {
    screen: gate.screen,
    phone: gate.screen.width < COMPUTER_WIDTH,
    beeScale: gate.beeScale,
    takeoff: gate.takeoff,
    word,
    letters,
    underlineY: underlineY(parts.letters[0]!, word),
    perch,
  };
}

/** Just under the baseline, through any tails that hang below it, to keep clear of the respelling. */
function underlineY(letter: HTMLElement, word: Box): number {
  const style = getComputedStyle(letter);
  const size = parseFloat(style.fontSize) || word.height;
  const ink = letterInk(letter.textContent ?? "", fontOf(style));
  const baseline = word.y + (ink ? ink.baseline * size : word.height * 0.78);
  return baseline + 0.2 * size;
}

interface Stage {
  gate: HTMLElement;
  bee: SVGSVGElement;
  paint: (ms: number) => void;
}

function buildStage(overlay: HTMLElement, gate: GateAtTap, flight: Flight): Stage {
  const { screen } = gate;
  const height = Math.min(screen.y + screen.height, document.documentElement.scrollHeight);
  overlay.className = "flight";
  overlay.setAttribute("aria-hidden", "true");
  overlay.style.height = `${height}px`;

  const copy = gate.copy.cloneNode(true) as HTMLElement;
  copy.inert = true;
  copy.classList.add("flight__gate");
  Object.assign(copy.style, {
    left: `${gate.box.x}px`,
    top: `${gate.box.y}px`,
    width: `${gate.box.width}px`,
    height: `${gate.box.height}px`,
  });

  const canvas = document.createElement("canvas");
  const ratio = devicePixelRatio || 1;
  canvas.className = "flight__trail";
  canvas.width = Math.ceil(screen.width * ratio);
  canvas.height = Math.ceil(height * ratio);
  canvas.style.width = `${screen.width}px`;
  canvas.style.height = `${height}px`;
  const context = canvas.getContext("2d");

  const bee = gate.bee.cloneNode(true) as SVGSVGElement;
  bee.setAttribute("class", "flight__bee");
  bee.style.width = `${BEE_FRAME.width * flight.scene.beeScale}px`;

  overlay.append(copy, canvas, bee);
  return {
    gate: copy,
    bee,
    paint: (ms) => {
      if (!context) return;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, screen.width, height);
      paintTrail(context, flight, ms);
      paintInk(context, flight, ms);
    },
  };
}

function paintTrail(context: CanvasRenderingContext2D, flight: Flight, ms: number) {
  const radius = flight.scene.phone ? 1.6 : 2.3;
  context.fillStyle = INK;
  for (const dot of flight.trail?.at(ms) ?? []) {
    context.globalAlpha = dot.opacity;
    context.beginPath();
    context.arc(dot.x, dot.y, radius, 0, 2 * Math.PI);
    context.fill();
  }
  context.globalAlpha = 1;
}

/** A filled band, thinning where the ink is old, its fade carried by a gradient along it. */
function paintInk(context: CanvasRenderingContext2D, flight: Flight, ms: number) {
  const spots = flight.ink?.at(ms) ?? [];
  if (spots.length < 2) return;
  const first = spots[0]!.x;
  const last = spots.at(-1)!.x;
  if (last <= first) return;
  const gradient = context.createLinearGradient(first, 0, last, 0);
  for (const spot of spots) {
    gradient.addColorStop((spot.x - first) / (last - first), withOpacity(INK, spot.opacity));
  }
  context.fillStyle = gradient;
  context.beginPath();
  spots.forEach((spot, i) => {
    const y = spot.y - spot.halfThickness;
    if (i === 0) context.moveTo(spot.x, y);
    else context.lineTo(spot.x, y);
  });
  for (const spot of [...spots].reverse()) context.lineTo(spot.x, spot.y + spot.halfThickness);
  context.closePath();
  context.fill();
}

function withOpacity(hex: string, opacity: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${opacity.toFixed(3)})`;
}

function showBee(bee: SVGSVGElement, pose: Pose, flight: Flight, parts: Parts, ms: number) {
  if (pose.landed && parts.perch) {
    bee.remove();
    parts.perch.style.visibility = "";
    dip(parts, ms - flight.durationMs, flight.scene.phone);
  } else if (pose.gone) {
    bee.remove();
  } else {
    placeBee(bee, pose, flight.scene.beeScale);
  }
}

function placeBee(bee: SVGSVGElement, pose: Pose, scale: number) {
  const holdX = (pose.holds.x - BEE_FRAME.x) * scale;
  const holdY = (pose.holds.y - BEE_FRAME.y) * scale;
  bee.style.transform =
    `translate(${pose.at.x}px, ${pose.at.y}px) rotate(${pose.tilt}deg) ` +
    `scale(${pose.horizontalScale}, 1) translate(${-holdX}px, ${-holdY}px)`;
  const [near, far] = bee.querySelectorAll(".bee__wing");
  near?.setAttribute("transform", `rotate(${pose.wingBeat})`);
  far?.setAttribute("transform", `rotate(${-pose.wingBeat})`);
  for (const legs of bee.querySelectorAll(".bee__legs")) {
    const worn = legs.classList.contains(`bee__legs--${pose.legs}`);
    if (worn) legs.removeAttribute("display");
    else legs.setAttribute("display", "none");
  }
}

const SKY_PROPERTIES = ["--sky-x", "--sky-y", "--sky-width", "--sky-height"];

function placeSky(panel: HTMLElement, final: Box, sky: Box) {
  const values = [sky.x - final.x, sky.y - final.y, sky.width, sky.height];
  SKY_PROPERTIES.forEach((property, i) => panel.style.setProperty(property, `${values[i]}px`));
}

function stillUnder(sky: Box, final: Box, box: Box): boolean {
  return overlap(sky, box) && !overlap(final, box);
}

function leave(piece: Piece, bee: Point, elapsedMs: number) {
  const share = clamp(elapsedMs / GOES_MS, 0, 1);
  const away = distanceBetween(bee, piece.anchor) || 1;
  const drift = 14 * smooth(share);
  piece.element.style.opacity = String(1 - smooth(share));
  piece.element.style.transform = `translate(${((piece.anchor.x - bee.x) / away) * drift}px, ${((piece.anchor.y - bee.y) / away) * drift}px)`;
}

/** Height counts for 0.4 of width, so that a line of the start gate goes together. */
function distanceFlattened(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, (b.y - a.y) * 0.4);
}

function come(element: HTMLElement, elapsedMs: number) {
  const share = smooth(clamp(elapsedMs / COMES_MS, 0, 1));
  element.style.opacity = String(share);
  element.style.transform = share < 1 ? `translateY(${6 * (1 - share)}px)` : "";
}

/** Letters are moved by `top`, since a transform does nothing to an inline box. */
function rise(letter: HTMLElement, elapsedMs: number) {
  if (elapsedMs < 0) return;
  const share = 1 - (1 - clamp(elapsedMs / LETTER_RISE_MS, 0, 1)) ** 3;
  letter.style.opacity = String(share);
  letter.style.top = share < 1 ? `${0.2 * (1 - share)}em` : "";
}

/** The letter gives a little under the bee as it lands. */
function dip(parts: Parts, elapsedMs: number, phone: boolean) {
  const letter = parts.letters[Number(parts.perch?.dataset.letter)];
  if (!letter || !parts.perch) return;
  const depth = (phone ? 3 : 5) * Math.sin(Math.PI * clamp(elapsedMs / DIP_MS, 0, 1));
  letter.style.top = depth > 0.01 ? `${depth}px` : "";
  parts.perch.style.transform = depth > 0.01 ? `translateY(${depth}px)` : "";
}

function gateWords(gate: HTMLElement): HTMLElement[] {
  const walker = document.createTreeWalker(gate, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    if (text.parentElement?.closest("button")) continue;
    const words = text.data.split(/(\s+)/);
    text.replaceWith(
      ...words.map((word) => {
        if (/^\s*$/.test(word)) return word;
        const span = document.createElement("span");
        span.className = "flight__word";
        span.textContent = word;
        return span;
      }),
    );
  }
  return [...gate.querySelectorAll<HTMLElement>(".flight__word, button")];
}

/** Measured as the stylesheet's breakpoints measure it, so that `phone` agrees with them. */
function screenBox(): Box {
  return { x: scrollX, y: scrollY, width: innerWidth, height: innerHeight };
}

function pageBox(rect: DOMRect): Box {
  return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height };
}

interface Piece {
  element: HTMLElement;
  box: Box;
  anchor: Point;
  startedMs: number | null;
}

function pieceOf(element: HTMLElement): Piece {
  const box = pageBox(element.getBoundingClientRect());
  return {
    element,
    box,
    anchor: { x: box.x + Math.min(box.width, 260) / 2, y: box.y + box.height / 2 },
    startedMs: null,
  };
}

function unionOf(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

function mixBoxes(a: Box, b: Box, share: number): Box {
  return {
    x: lerp(a.x, b.x, share),
    y: lerp(a.y, b.y, share),
    width: lerp(a.width, b.width, share),
    height: lerp(a.height, b.height, share),
  };
}

function overlap(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
