/**
 * The shape of SovNation's globe: a sheet of map whose curvature goes from 0
 * (the flat map, exactly as the camera shows it) to 1 (a whole ball). At every
 * step in between it is a real surface, a piece of a larger ball that closes
 * on itself, so nothing on it stretches.
 *
 * Pure maths, shared by the camera (CSS pixels) and the renderer (canvas
 * pixels). sheet.glsl does the same sums on the GPU: change both together.
 *
 * Places on the map are (u, v), 0..1 from its top left corner. On screen, x
 * goes right and y goes DOWN from the middle of the view.
 */

/** How far the eye stands from the front of the ball, in radii. */
export const EYE = 7;
/** A ball of radius 1 looks this large from there. */
export const LIMB = EYE / Math.sqrt((EYE + 1) ** 2 - 1);
/**
 * Share of the map left out at its left and right edges once the ball is
 * closed: the Earth map is drawn with a dark margin there, which would leave
 * a seam from pole to pole.
 */
export const EDGE = 0.0098;
/** The least curvature worked out: less than half a pixel from flat. */
export const FLATTEST = 3e-4;

export interface SheetPose {
  /** Curvature: 0 flat, 1 a whole ball. */
  k: number;
  /** Turn about the poles' axis, then tilt toward the viewer (rad). */
  spin: number;
  tilt: number;
  /** Screen pixels per radius of the ball, at its front. */
  scale: number;
  /** Where the sheet's pivot shows, from the middle of the view. */
  x: number;
  y: number;
}

export interface Placed {
  x: number;
  y: number;
  /** Whether that side of the sheet faces the viewer. */
  front: boolean;
}

type Vec = [number, number, number];

/** Longitude and latitude (rad) on the sheet of a place on the map. */
export function sheetAngles(
  u: number,
  v: number,
  k: number,
): { lon: number; lat: number } {
  const e = EDGE * k;
  return {
    lon: ((u - e) / (1 - 2 * e) - 0.5) * 2 * Math.PI,
    lat: (0.5 - v) * Math.PI,
  };
}

function turn(p: Vec, spin: number, tilt: number): Vec {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const x = c * p[0] + s * p[2];
  const z = c * p[2] - s * p[0];
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  return [x, ct * p[1] - st * z, st * p[1] + ct * z];
}

function turnBack(p: Vec, spin: number, tilt: number): Vec {
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const y = ct * p[1] + st * p[2];
  const z = ct * p[2] - st * p[1];
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  return [c * p[0] - s * z, y, s * p[0] + c * z];
}

/** Where a place of the map shows on screen. */
export function placeOnSheet(pose: SheetPose, u: number, v: number): Placed {
  const k = Math.max(FLATTEST, pose.k);
  const { lon, lat } = sheetAngles(u, v, k);
  const a = lon * k;
  const b = lat * k;
  const n: Vec = [
    Math.cos(b) * Math.sin(a),
    Math.sin(b),
    Math.cos(b) * Math.cos(a),
  ];
  const r = 1 / k;
  const p = turn(
    [n[0] * r, n[1] * r, n[2] * r - r + pose.k],
    pose.spin,
    pose.tilt,
  );
  const w = EYE / (EYE - (p[2] - pose.k));
  // Facing: the way from the place to the eye goes out of the sheet.
  const out = turn(n, pose.spin, pose.tilt);
  const toEye = EYE + pose.k - p[2];
  const front = -out[0] * p[0] - out[1] * p[1] + out[2] * toEye > 0;
  return {
    x: pose.x + p[0] * pose.scale * w,
    y: pose.y - p[1] * pose.scale * w,
    front,
  };
}

/**
 * The place of the map under a point of the screen, on the whole ball (k 1);
 * null beside it.
 */
export function pickOnBall(
  pose: SheetPose,
  x: number,
  y: number,
): { u: number; v: number } | null {
  const qx = (x - pose.x) / pose.scale;
  const qy = -(y - pose.y) / pose.scale;
  // From the eye at (0, 0, EYE + 1) through (qx, qy, 1).
  const a = qx * qx + qy * qy + EYE * EYE;
  const b = -EYE * (EYE + 1);
  const c = (EYE + 1) ** 2 - 1;
  const d = b * b - a * c;
  if (d < 0) return null;
  const t = (-b - Math.sqrt(d)) / a;
  const p = turnBack([qx * t, qy * t, EYE + 1 - EYE * t], pose.spin, pose.tilt);
  const lon = Math.atan2(p[0], p[2]);
  const lat = Math.asin(Math.max(-1, Math.min(1, p[1])));
  return {
    u: EDGE + (lon / (2 * Math.PI) + 0.5) * (1 - 2 * EDGE),
    v: 0.5 - lat / Math.PI,
  };
}

/** A direction on the closed ball, turned as the ball is. */
export function facing(
  pose: Pick<SheetPose, "spin" | "tilt">,
  direction: readonly [number, number, number],
): [number, number, number] {
  return turn([...direction], pose.spin, pose.tilt);
}

/** The other way: a direction of the view, on the ball. */
export function fromView(
  pose: Pick<SheetPose, "spin" | "tilt">,
  direction: readonly [number, number, number],
): [number, number, number] {
  return turnBack([...direction], pose.spin, pose.tilt);
}

export function onBall(lon: number, lat: number): [number, number, number] {
  return [
    Math.cos(lat) * Math.sin(lon),
    Math.sin(lat),
    Math.cos(lat) * Math.cos(lon),
  ];
}
