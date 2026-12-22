/**
 * What the influences throw on the map: recipes only, like recipes.ts. The
 * land they change is the business of shaders/influence/.
 */

import type { Way } from "../influence/levy";
import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import { pennant } from "./battle";
import { crackle } from "./emp";
import {
  between,
  count,
  type Kitchen,
  type Rgb,
  smoke,
  sparks,
} from "./recipes";

/** The heart of a country's grid gives way: everything starts from there. */
export function gridFalls(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Arc, x, y, size: 7.5, life: 0.9 });
  k.flash(x, y, 26, 0.6);
  crackle(k, x, y, 30, 9);
  smoke(k, x, y, 5, 1.2, 2.6, 0.4);
}

/** A transformer blows as the dark gets there. */
export function transformerBlows(
  k: Kitchen,
  x: number,
  y: number,
  delay: number,
): void {
  const size = between(k, 1.6, 3);
  k.blast({ kind: BlastKind.Arc, x, y, size, life: 0.34, delay });
  k.flash(x, y, 9, 0.35, delay);
  crackle(k, x, y, 7, 4.6, delay);
  if (k.random() < 0.35 * k.density) smoke(k, x, y, 2, 0.9, 1.8, delay + 0.2);
}

/** In the dark, a wire still jumps here and there. */
export function wireJumps(k: Kitchen, x: number, y: number): void {
  const at = [x + between(k, -3, 3), y + between(k, -1.6, 1.6)] as const;
  crackle(k, ...at, 6, 3.6);
  k.flash(...at, 5, 0.25);
  if (k.random() < 0.5) {
    k.blast({
      kind: BlastKind.Arc,
      x: at[0],
      y: at[1],
      size: between(k, 1, 1.8),
      life: 0.24,
    });
  }
}

/** A few shots out of a hideout, and its smoke. */
export function ambush(k: Kitchen, x: number, y: number): void {
  const way = k.random() * Math.PI * 2;
  const [cx, cy] = [Math.cos(way), Math.sin(way) * 0.8];
  const far = between(k, 3.5, 6);
  const speed = 26;
  k.flash(x, y, 3, 0.18);
  for (let i = count(k, 3, 1); i > 0; i--) {
    k.particle({
      x: x + cx,
      y: y + cy,
      vx: cx * speed,
      vy: cy * speed,
      delay: i * 0.09,
      life: (far * between(k, 0.8, 1.2)) / speed,
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
  if (k.random() < 0.6) sparks(k, x + cx * far, y + cy * far, 2, 1.6, 0.25);
  if (k.random() < 0.4) smoke(k, x, y, 1.5, 0.9, 1.6, 0.1);
}

/** Tiles a soldier walks in a second, from one row to the next (seconds). */
const MARCH = 3.2;
const ROW = 0.36;
/** They leave from the edge of the town. */
const GATES = 1.4;
/** Share of them with a torch, by night and by day. */
const TORCHES = [0.2, 0.11];

interface Column {
  color: Rgb;
  rows: number;
  /** 1 by day, 0 by night. */
  day: number;
}

/** What tells a soldier from another: whether they hold a torch, and how
 *  light it is where they are (particle.frag.glsl reads it back). */
function soldierSeed(k: Kitchen, day: number): number {
  const torches = TORCHES[0] + (TORCHES[1] - TORCHES[0]) * day;
  return (k.random() < torches ? 0.5 : 0) + 0.49 * day;
}

/**
 * A few rows of soldiers on their way: out of a town at (x, y), or back to
 * it within `left` seconds.
 */
export function platoon(
  k: Kitchen,
  { x, y }: { x: number; y: number },
  way: Way,
  { color, rows, day }: Column,
  left: number | null,
): void {
  const back = left !== null;
  // Two abreast on a road that bends: short of the border, not on it.
  const most = way.far - 0.7;
  const far = back ? Math.min(most, left * MARCH + GATES) : most;
  const walk = (far - GATES) / MARCH;
  if (walk < 0.4) return;
  const from = back ? far : GATES;
  const speed = back ? -MARCH : MARCH;
  // Half the towns keep to one side of the road, half to the other.
  const bend = between(k, -0.05, 0.05);
  const [cx, cy] = [way.x - way.y * bend, way.y + way.x * bend];
  for (let row = 0; row < rows; row++) {
    for (const file of [-0.5, 0.5]) {
      const off = file + between(k, -0.12, 0.12);
      k.particle({
        x: x + cx * from - cy * off,
        y: y + cy * from + cx * off,
        vx: cx * speed,
        vy: cy * speed,
        delay: row * ROW + between(k, 0, 0.06),
        life: walk * between(k, 0.86, 0.98),
        size: 0.8,
        ramp: Ramp.Soldier,
        color,
        seed: soldierSeed(k, day),
      });
    }
  }
}

/** The people of a town are called up: its colours go up over the roofs. */
export function callsToArms(
  k: Kitchen,
  x: number,
  y: number,
  color: Rgb,
  delay: number,
): void {
  pennant(k, x + between(k, -1, 1), y - 2, color, delay, 3);
  dustUp(k, x, y, delay);
}

function dustUp(k: Kitchen, x: number, y: number, delay: number): void {
  for (let i = count(k, 5, 1); i > 0; i--) {
    k.particle({
      x: x + between(k, -2.4, 2.4),
      y: y + between(k, 0.4, 1.8),
      vx: between(k, -0.8, 0.8),
      vz: between(k, 0.3, 1),
      drag: 1.4,
      delay: delay + k.random() * 0.8,
      life: between(k, 0.7, 1.4),
      size: k.random() < 0.3 ? 1 : 0.6,
      ramp: Ramp.Dust,
    });
  }
}

/** The power is back in a town: a few warm lights go up. */
export function townRelights(
  k: Kitchen,
  x: number,
  y: number,
  delay: number,
): void {
  k.flash(x, y, 12, 0.8, delay);
  for (let i = count(k, 5, 1); i > 0; i--) {
    k.particle({
      x: x + between(k, -3, 3),
      y: y + between(k, -1.6, 1.6),
      vz: between(k, 0.8, 2.4),
      drag: 0.8,
      delay: delay + k.random() * 0.4,
      life: between(k, 0.5, 1.1),
      size: k.random() < 0.3 ? 1 : 0.6,
      ramp: Ramp.Spark,
    });
  }
}

/** One drum of a boom is thrown overboard. */
export function drumDrops(
  k: Kitchen,
  x: number,
  y: number,
  delay: number,
): void {
  const size = between(k, 0.9, 1.3);
  k.blast({ kind: BlastKind.Splash, x, y, size, life: 0.7, delay });
  for (let i = count(k, 5, 2); i > 0; i--) {
    k.particle({
      x: x + between(k, -0.4, 0.4),
      y: y + between(k, -0.2, 0.3),
      vx: between(k, -1.6, 1.6),
      vz: between(k, 1.6, 3.6),
      gravity: 8,
      delay,
      life: between(k, 0.35, 0.7),
      size: 0.5,
      ramp: Ramp.Foam,
    });
  }
}

/** The purse is put on the table: gold rains on the capital. */
export function purseOpens(k: Kitchen, x: number, y: number): void {
  k.flash(x, y, 16, 0.7);
  for (let i = count(k, 34, 8); i > 0; i--) {
    const delay = k.random() ** 1.5 * 1.3;
    const px = x + between(k, -5, 5);
    const py = y + between(k, -2.4, 2.4);
    const falls = between(k, 0.45, 0.6);
    const from = between(k, 9, 13);
    k.particle({
      ...{ x: px, y: py, z: from, vz: -from / falls },
      ...{ delay, life: falls, size: 2, ramp: Ramp.Coin },
    });
    // ... and bounces.
    k.particle({
      ...{ x: px, y: py, vx: between(k, -2, 2), vy: between(k, -1, 1) },
      ...{ vz: between(k, 3, 6), gravity: 19, delay: delay + falls },
      ...{ life: between(k, 0.5, 0.8), size: 2, ramp: Ramp.Coin },
    });
  }
}

/** A piece of land that was worth something is taken: it pays at once. */
export function landPays(k: Kitchen, x: number, y: number): void {
  // A coin or two jump out of the ground, high enough to be seen as such.
  for (let i = count(k, 3, 1); i > 0; i--) {
    k.particle({
      ...{ x, y, vx: between(k, -3.4, 3.4), vy: between(k, -1.6, 1.6) },
      ...{ vz: between(k, 8, 13), gravity: 19, delay: k.random() * 0.3 },
      ...{ life: between(k, 0.85, 1.25), size: 2, ramp: Ramp.Coin },
    });
  }
}
