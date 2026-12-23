/**
 * The way a plane takes from one place and heading to another: it turns, flies
 * straight, and turns again to come in along its heading, never tighter than
 * its radius. Of the four such ways there are, the shortest.
 */

export interface Pose {
  /** Tiles. */
  x: number;
  y: number;
  /** Radians, y down: it grows as one turns to starboard. */
  heading: number;
}

export interface Curve {
  from: Pose;
  radius: number;
  /** Radians, signed like a heading. */
  first: number;
  straight: number;
  last: number;
  /** Tiles from end to end. */
  long: number;
}

const TAU = Math.PI * 2;

/** The turn to make on side `s` (1 or -1), radians, 0 to a whole turn. */
function turn(angle: number, s: number): number {
  const a = s * angle;
  const t = a - Math.floor(a / TAU) * TAU;
  return t > TAU - 1e-6 ? 0 : t;
}

export function curveTo(from: Pose, to: Pose, radius: number): Curve {
  let best: Curve | null = null;
  for (const s1 of [1, -1]) {
    const x1 = from.x - s1 * radius * Math.sin(from.heading);
    const y1 = from.y + s1 * radius * Math.cos(from.heading);
    for (const s2 of [1, -1]) {
      const dx = to.x - s2 * radius * Math.sin(to.heading) - x1;
      const dy = to.y + s2 * radius * Math.cos(to.heading) - y1;
      let straight = Math.hypot(dx, dy);
      let along = Math.atan2(dy, dx);
      if (s1 !== s2) {
        // From one side to the other: between the two circles.
        const room = straight * straight - 4 * radius * radius;
        if (room < 0) continue;
        straight = Math.sqrt(room);
        along += Math.atan2(2 * s1 * radius, straight);
      }
      const first = turn(along - from.heading, s1);
      const last = turn(to.heading - along, s2);
      const long = straight + (first + last) * radius;
      if (best === null || long < best.long) {
        best = {
          ...{ from, radius, straight, long },
          first: first * s1,
          last: last * s2,
        };
      }
    }
  }
  return best!;
}

function turned({ x, y, heading }: Pose, by: number, radius: number): Pose {
  const s = Math.sign(by);
  const to = heading + by;
  return {
    x: x + s * radius * (Math.sin(to) - Math.sin(heading)),
    y: y - s * radius * (Math.cos(to) - Math.cos(heading)),
    heading: to,
  };
}

export function ahead({ x, y, heading }: Pose, by: number): Pose {
  return {
    x: x + Math.cos(heading) * by,
    y: y + Math.sin(heading) * by,
    heading,
  };
}

/** Where one is `s` tiles along it; before its start and past its end, on the
 *  straight line it comes from or goes to. */
export function poseAt(c: Curve, s: number): Pose {
  if (s <= 0) return ahead(c.from, s);
  const { radius: r } = c;
  const a = Math.abs(c.first) * r;
  if (s < a) return turned(c.from, (Math.sign(c.first) * s) / r, r);
  const out = turned(c.from, c.first, r);
  if (s < a + c.straight) return ahead(out, s - a);
  const back = ahead(out, c.straight);
  const left = s - a - c.straight;
  const b = Math.abs(c.last) * r;
  if (left < b) return turned(back, (Math.sign(c.last) * left) / r, r);
  return ahead(turned(back, c.last, r), left - b);
}

/** How much it bends there, radians a tile, signed like a heading. */
export function bendAt(c: Curve, s: number): number {
  const { radius: r } = c;
  const a = Math.abs(c.first) * r;
  if (s < 0 || s >= c.long) return 0;
  if (s < a) return Math.sign(c.first) / r;
  return s < a + c.straight ? 0 : Math.sign(c.last) / r;
}
