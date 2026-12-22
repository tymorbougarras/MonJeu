/**
 * The EMP missile: a small one that breaks nothing and switches a building
 * off. It lands like any missile, heavy and dry, in a burst of earth without
 * a flame; only then comes the spark, and the lights go out.
 */

import { BlastKind } from "../passes/BlastPass";
import { type Particle, Ramp } from "../passes/ParticlePass";
import { EMP_RELIGHT, EMP_SPARK } from "./empTimes";
import { rollOut, TICK, type Way } from "./movements";
import {
  between,
  count,
  type Kitchen,
  type Rgb,
  smoke,
  sparks,
  TAU,
} from "./recipes";

/** What the spark covers, tiles. */
export const EMP_REACH = 4.6;

const ICE: Rgb = [0.55, 0.86, 1];

/** Out of its silo: a cough of white smoke and a kick, no pillar of fire. */
export function empLaunch(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 3, life: 0.55 });
  k.flash(x, y, 13, 0.7);
  rollOut(k, x, y, 26, 5.4);
  // Thrown back behind it, low.
  for (let i = count(k, 30, 6); i > 0; i--) {
    const a = heading + Math.PI + between(k, -0.55, 0.55);
    const v = between(k, 4, 15);
    k.particle({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8,
      vz: between(k, 0.5, 3),
      drag: 2.4,
      delay: k.random() * 0.3,
      life: between(k, 0.8, 2.2),
      size: between(k, 1, 2),
      ramp: i % 4 === 0 ? Ramp.Dust : Ramp.Smoke,
    });
  }
  crackle(k, x, y, 7, 5);
}

/** In flight: a hard little flame, a thin thread, now and then a spark. */
export function empTrail(k: Kitchen, way: Way, length: number): void {
  const step = Math.hypot(way.dx, way.dy);
  if (step === 0) return;
  const cx = way.dx / step;
  const cy = way.dy / step;
  const n = count(k, 3 + step * 1.6, 2);
  for (let i = 0; i < n; i++) {
    const t = (i + k.random()) / n;
    const at = {
      x: way.x + way.dx * t - cx * length * 0.46,
      y: way.y + way.dy * t - cy * length * 0.46,
      delay: t * TICK,
    };
    k.particle({
      ...at,
      vx: -cx * between(k, 2, 6),
      vy: -cy * between(k, 2, 6),
      drag: 2,
      life: between(k, 0.14, 0.34),
      size: between(k, 0.6, 1.1),
      ramp: Ramp.Ice,
    });
    k.particle({
      ...at,
      vx: between(k, 0.1, 0.5),
      vy: between(k, -0.15, 0.15),
      delay: 0.1 + t * TICK,
      life: between(k, 1.1, 2.4),
      size: between(k, 0.6, 1),
      ramp: Ramp.Smoke,
    });
  }
  // The charge it carries leaks out.
  if (k.random() < 0.45 * k.density) {
    crackle(k, way.x + way.dx, way.y + way.dy, 2, 3.2);
  }
}

/** Stopped in the air: a small dry bang, and its charge spills out. */
export function empShotDown(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 2.4, life: 0.7 });
  k.flash(x, y, 7, 0.5);
  sparks(k, x, y, 14, 3.4);
  smoke(k, x, y, 5, 0.9, 1.6, 0.15);
  crackle(k, x, y, 16, 4.2, 0.06);
}

/**
 * It lands. `heading`: its way in; `dark`: the building does go out (one
 * that was hit a moment ago is safe, and takes the blow only).
 */
export function empImpact(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  dark: boolean,
): void {
  k.blast({ kind: BlastKind.Earth, x, y, size: 7.6, life: 3.8 });
  k.flash(x, y, 11, 0.35);
  // Clods and pieces of wall, most of them on the way it was going.
  for (let i = count(k, 46, 12); i > 0; i--) {
    const on = i % 3 !== 0;
    const a = on ? heading + between(k, -0.8, 0.8) : k.random() * TAU;
    const v = between(k, 3, on ? 13 : 8);
    const clod: Particle = {
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8,
      vz: between(k, 6, 17),
      gravity: 26,
      drag: 0.4,
      delay: k.random() * 0.07,
      life: between(k, 0.65, 1.3),
      size: k.random() < 0.25 ? 1.5 : 1,
      ramp: Ramp.Earth,
    };
    k.particle(clod);
    if (i % 4 === 0) {
      k.particle({
        ...clod,
        delay: clod.delay! + 0.06,
        size: 0.8,
        ramp: Ramp.Dust,
      });
    }
  }
  // The dust runs along the ground, then hangs over the place.
  for (let i = count(k, 30, 8); i > 0; i--) {
    const a = k.random() * TAU;
    const v = between(k, 7, 13);
    k.particle({
      x: x + Math.cos(a) * 3,
      y: y + Math.sin(a) * 2.2,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.7,
      vz: 0.6,
      drag: 1.9,
      delay: 0.04 + k.random() * 0.08,
      life: between(k, 0.7, 1.5),
      size: between(k, 0.8, 1.6),
      ramp: Ramp.Dust,
    });
  }
  for (let i = count(k, 30, 8); i > 0; i--) {
    const a = k.random() * TAU;
    const r = 5.5 * Math.sqrt(k.random());
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r * 0.75,
      vx: between(k, 0.3, 1.5),
      vz: between(k, 0.4, 2.4),
      drag: 0.5,
      delay: between(k, 0.9, 2.4),
      life: between(k, 1.4, 3.6),
      size: between(k, 0.8, 1.7),
      ramp: Ramp.Dust,
    });
  }
  smoke(k, x, y, 6, 1.4, 4, 1.4);
  empSpark(k, x, y, dark);
}

/** The spark itself: lightning on the ground, a ring, what it leaves. */
function empSpark(k: Kitchen, x: number, y: number, dark: boolean): void {
  const strong = dark ? 1 : 0.55;
  k.blast({
    kind: BlastKind.Arc,
    x,
    y,
    size: EMP_REACH * (0.75 + 0.5 * strong),
    life: 0.85,
    delay: EMP_SPARK,
  });
  k.flash(x, y, 24 * strong, 0.5, EMP_SPARK);
  crackle(k, x, y, 34 * strong, 8.5, EMP_SPARK);
  if (!dark) return;
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: EMP_REACH * 2,
    life: 0.8,
    delay: EMP_SPARK + 0.03,
    angle: 1,
    color: ICE,
  });
  // It runs through the place until the last light is out.
  for (const [delay, size] of [
    [0.55, 2.6],
    [0.82, 2],
    [1.15, 1.5],
  ]) {
    const a = k.random() * TAU;
    const [sx, sy] = [x + Math.cos(a) * 2.4, y + Math.sin(a) * 1.7];
    k.blast({ kind: BlastKind.Arc, x: sx, y: sy, size, life: 0.3, delay });
    k.flash(sx, sy, 7, 0.25, delay);
    crackle(k, sx, sy, 5, 4, delay);
  }
}

/** Little blue sparks jumping off something. */
export function crackle(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
  delay = 0,
): void {
  for (let i = count(k, n, 1); i > 0; i--) {
    const a = k.random() * TAU;
    const v = reach * between(k, 0.4, 1.6);
    const spark: Particle = {
      x: x + between(k, -0.6, 0.6),
      y: y + between(k, -0.4, 0.4),
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.7,
      vz: reach * between(k, 0.3, 1.3),
      gravity: reach * 3.4,
      drag: 1.2,
      delay: delay + k.random() * 0.12,
      life: between(k, 0.25, 0.75),
      size: k.random() < 0.3 ? 1 : 0.6,
      ramp: Ramp.Ice,
    };
    k.particle({ ...spark, delay: spark.delay! + 0.03, size: 0.5 });
    k.particle(spark);
  }
}

/** A building that is off: now and then a short circuit. */
export function empLeft(k: Kitchen, x: number, y: number): void {
  if (k.random() > 0.05 * k.density) return;
  const [sx, sy] = [x + between(k, -3, 3), y + between(k, -1.5, 1.5)];
  crackle(k, sx, sy, 5, 3.4);
  if (k.random() < 0.4) {
    k.blast({ kind: BlastKind.Arc, x: sx, y: sy, size: 1.3, life: 0.22 });
  }
}

/** The power is back: a warm breath of light. */
export function empOver(k: Kitchen, x: number, y: number): void {
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: 5.5,
    life: 0.8,
    delay: EMP_RELIGHT * 0.5,
    color: [1, 0.88, 0.6],
  });
  k.flash(x, y, 14, 0.8, EMP_RELIGHT * 0.5);
  crackle(k, x, y, 8, 4);
}
