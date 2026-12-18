export interface Point {
  x: number;
  y: number;
}

/** A line through the air, as points close enough together to be read as one. */
export class Track {
  private constructor(
    readonly points: readonly Point[],
    private readonly distances: readonly number[],
  ) {}

  static through(points: readonly Point[]): Track {
    const distances = [0];
    for (let i = 1; i < points.length; i++) {
      distances.push(distances[i - 1]! + distanceBetween(points[i - 1]!, points[i]!));
    }
    return new Track(points, distances);
  }

  get length(): number {
    return this.distances.at(-1)!;
  }

  at(distance: number): Point {
    const d = clamp(distance, 0, this.length);
    let low = 0;
    let high = this.distances.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (this.distances[middle]! <= d) low = middle;
      else high = middle;
    }
    const from = this.points[low]!;
    const to = this.points[high]!;
    const span = this.distances[high]! - this.distances[low]!;
    const share = span === 0 ? 0 : (d - this.distances[low]!) / span;
    return mixPoints(from, to, share);
  }

  /** Which way the line runs at `distance`, looking `reach` either side to smooth out the sampling. */
  heading(distance: number, reach = 26): Point {
    const behind = this.at(distance - reach);
    const ahead = this.at(distance + reach);
    const run = distanceBetween(behind, ahead) || 1;
    return { x: (ahead.x - behind.x) / run, y: (ahead.y - behind.y) / run };
  }
}

/** Builds a Track a stroke at a time, noting the distance at any point worth naming. */
export class Course<Mark extends string> {
  private readonly points: Point[];
  private readonly marks = new Map<Mark, number>();

  constructor(start: Point) {
    this.points = [start];
  }

  private get end(): Point {
    return this.points.at(-1)!;
  }

  curve(control1: Point, control2: Point, to: Point): this {
    const from = this.end;
    const steps = Math.max(8, Math.ceil(roughLength(from, control1, control2, to) / 2));
    for (let i = 1; i <= steps; i++) this.points.push(cubic(from, control1, control2, to, i / steps));
    return this;
  }

  /** Along to `x` in gentle humps either side of the current height, the first one dipping. It sets off and arrives level. */
  wave(x: number, humps: number, depth: number): this {
    const from = this.end;
    const steps = Math.max(8, Math.ceil(Math.abs(x - from.x) / 2));
    for (let i = 1; i <= steps; i++) {
      const share = i / steps;
      const level = smooth(clamp(2 * humps * share, 0, 1)) * smooth(clamp(2 * humps * (1 - share), 0, 1));
      this.points.push({
        x: lerp(from.x, x, share),
        y: from.y + (depth / 2) * Math.sin(Math.PI * humps * share) * level,
      });
    }
    return this;
  }

  /**
   * One loop, flown up and back over the top, entered and left heading right. It
   * drifts forward by `drift` so that the way out does not retrace the way in.
   */
  loop(across: number, high: number, drift = 0): this {
    const from = this.end;
    const steps = Math.ceil((Math.PI * (across + high)) / 2);
    for (let i = 1; i <= steps; i++) {
      const turn = (2 * Math.PI * i) / steps;
      this.points.push({
        x: from.x + (across / 2) * Math.sin(turn) + (drift * i) / steps,
        y: from.y - (high / 2) * (1 - Math.cos(turn)),
      });
    }
    return this;
  }

  mark(name: Mark): this {
    this.marks.set(name, this.track().length);
    return this;
  }

  find(name: Mark): number | undefined {
    return this.marks.get(name);
  }

  marked(name: Mark): number {
    const distance = this.find(name);
    if (distance === undefined) throw new Error(`No mark called ${name}`);
    return distance;
  }

  track(): Track {
    return Track.through(this.points);
  }
}

export function distanceBetween(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerp(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

export function mixPoints(a: Point, b: Point, share: number): Point {
  return { x: lerp(a.x, b.x, share), y: lerp(a.y, b.y, share) };
}

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function cubic(p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y };
}

function roughLength(p0: Point, p1: Point, p2: Point, p3: Point): number {
  return distanceBetween(p0, p1) + distanceBetween(p1, p2) + distanceBetween(p2, p3);
}
