/**
 * What the influences throw on the map: recipes only, like recipes.ts. The
 * land they change is the business of shaders/influence/.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import { crackle } from "./emp";
import { between, count, type Kitchen, smoke } from "./recipes";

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
