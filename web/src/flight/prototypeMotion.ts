// PROTOTYPE, throwaway, never merge: motion variants for the landing and the underline,
// switched on the real start gate by ?flight=lands|underlines and ?variant=<key>. Dev builds only.
import type { Course } from "./track.ts";
import type { FlightKind, FlightMotion, Mark, Scene } from "./flightPlan.ts";
import { BASELINE_LANDINGS, BASELINE_UNDERLINES } from "./prototypeBaseline.ts";
import { LANDING_VARIANTS } from "./prototypeLandingVariants.ts";
import { UNDERLINE_VARIANTS } from "./prototypeUnderlineVariants.ts";

export interface MotionVariant {
  key: string;
  name: string;
  /** Replaces the nib's path. */
  course?: (scene: Scene) => Course<Mark>;
  /** Replaces the pace: time share of the flight in, distance share along the track out. */
  pace?: (course: Course<Mark>, length: number) => (share: number) => number;
  durationMs?: (scene: Scene) => number;
  /** Replaces the lean-in: given the flight's own tilt at this moment, the tilt to draw. */
  tilt?: (tilt: number, ms: number, flight: FlightMotion) => number;
}

export const VARIANTS: Partial<Record<FlightKind, readonly MotionVariant[]>> = {
  lands: [...BASELINE_LANDINGS, ...LANDING_VARIANTS],
  underlines: [...BASELINE_UNDERLINES, ...UNDERLINE_VARIANTS],
};

let params = import.meta.env?.DEV && typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;

/** For scratch measurements outside the browser: pretend the page was opened with this query. */
export function pretendQuery(search: string): void {
  params = new URLSearchParams(search);
}

export function forcedFlight(): FlightKind | null {
  const flight = params?.get("flight");
  return flight === "lands" || flight === "underlines" || flight === "crosses" ? flight : null;
}

export function motionVariant(kind: FlightKind): MotionVariant | null {
  const key = params?.get("variant");
  if (!key || forcedFlight() !== kind) return null;
  return VARIANTS[kind]?.find((v) => v.key === key) ?? null;
}
