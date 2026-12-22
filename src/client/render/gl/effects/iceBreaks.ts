/**
 * The ice that breaks: thrown up by a bomb along the rim of the hole as it
 * opens (BrokenIce.ts), pushed aside by the bow of a ship that cuts through.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import type { Crossing } from "./iceMarch";
import type { Way } from "./movements";
import { on, TICK } from "./movements";
import { between, count, type Kitchen, TAU } from "./recipes";

/**
 * A hole of `reach` tiles opens from its middle, after `quiet` seconds and in
 * `spread` more: slabs jump where it gets to, spray between them.
 */
export function iceShatters(
  k: Kitchen,
  x: number,
  y: number,
  reach: number,
  quiet: number,
  spread: number,
): void {
  // Slabs as big as the hole deserves, but still pixels.
  const big = Math.min(1.8, 0.7 + reach * 0.018);
  for (let i = count(k, 14 + reach * 2.6, 10); i > 0; i--) {
    const a = k.random() * TAU;
    // Most of them from the outer half: the middle is under the blast.
    const at = Math.sqrt(between(k, 0.12, 1));
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const out = between(k, 1.5, 4 + reach * 0.1);
    const vz = between(k, 4, 8 + reach * 0.12);
    const gravity = 9;
    k.particle({
      x: x + cos * at * reach,
      y: y + sin * at * reach,
      vx: cos * out,
      vy: sin * out,
      vz,
      gravity,
      drag: 0.4,
      delay: quiet + at * spread + k.random() * 0.12,
      // It falls back into the water, and is gone.
      life: (2 * vz) / gravity,
      size: between(k, 0.5, big),
      ramp: Ramp.Floe,
    });
  }
  // The water comes up through the cracks.
  for (let i = count(k, 8 + reach * 1.6, 6); i > 0; i--) {
    const a = k.random() * TAU;
    const at = between(k, 0.7, 1.02);
    k.particle({
      x: x + Math.cos(a) * at * reach,
      y: y + Math.sin(a) * at * reach,
      vx: Math.cos(a) * 1.5,
      vy: Math.sin(a) * 1.5,
      vz: between(k, 0.5, 2),
      gravity: 2,
      drag: 1.2,
      delay: quiet + at * spread,
      life: between(k, 0.6, 1.5),
      size: between(k, 0.6, 1.4),
      ramp: Ramp.Foam,
    });
  }
}

/**
 * A ship at work in the ice: its bow rides up, breaks it and shoulders the
 * pieces aside. `lasts`: seconds until it takes its next step.
 */
export function shouldersIce(
  k: Kitchen,
  way: Way,
  length: number,
  width: number,
  lasts: number,
): void {
  const cos = Math.cos(way.heading);
  const sin = Math.sin(way.heading);
  const heavy = width > 5;
  for (const side of [-1, 1]) {
    for (let i = count(k, heavy ? 3.2 : 2.4, 1); i > 0; i--) {
      const t = k.random();
      const at = on(
        way.x + way.dx * t,
        way.y + way.dy * t,
        way.heading,
        length * between(k, 0.34, 0.5),
        side * width * between(k, 0.12, 0.42),
      );
      const aside = side * between(k, 1.2, heavy ? 4.5 : 3);
      const ahead = between(k, 0, 1.4);
      const vz = between(k, 0.8, heavy ? 3.2 : 2.2);
      k.particle({
        ...at,
        vx: cos * ahead - sin * aside,
        vy: sin * ahead + cos * aside,
        vz,
        gravity: 5,
        drag: 1.1,
        delay: t * lasts,
        life: between(k, 0.7, 1.5),
        size: between(k, 0.5, heavy ? 1.5 : 1),
        ramp: Ramp.Floe,
      });
    }
    if (k.random() < k.density) {
      k.particle({
        ...on(way.x, way.y, way.heading, length * 0.46, side * width * 0.25),
        vx: -sin * side * 2,
        vy: cos * side * 2,
        vz: between(k, 0.6, 1.6),
        gravity: 3,
        drag: 1,
        delay: k.random() * lasts,
        life: between(k, 0.4, 0.9),
        size: heavy ? 1 : 0.5,
        ramp: Ramp.Foam,
      });
    }
  }
  if (heavy && k.random() < 0.25 * k.density) {
    const at = on(way.x, way.y, way.heading, length * 0.5, 0);
    k.blast({ kind: BlastKind.Splash, ...at, size: width * 0.5, life: 0.7 });
  }
}

/**
 * An army goes through the ice it was crossing: the water leaps up here and
 * there along its way, and slabs tip over.
 */
export function menFallIn(k: Kitchen, c: Crossing, half: number): void {
  const at = () => {
    const s = between(k, 0.08, 0.92) * c.long;
    const t = between(k, -half, half);
    return {
      x: c.x + c.wayX * s - c.wayY * t,
      y: c.y + c.wayY * s + c.wayX * t,
    };
  };
  for (let i = count(k, 2 + c.long * 0.4, 1); i > 0; i--) {
    const size = between(k, 0.7, 1.3);
    const delay = between(k, 0.1, 1);
    k.blast({ kind: BlastKind.Splash, ...at(), size, life: 0.6, delay });
  }
  for (let i = count(k, 8 + c.long * 2, 4); i > 0; i--) {
    const vz = between(k, 1.4, 3.4);
    k.particle({
      ...at(),
      vx: between(k, -1, 1),
      vy: between(k, -1, 1),
      vz,
      gravity: 6,
      drag: 0.8,
      delay: between(k, 0, 1.1),
      life: vz / 3,
      size: between(k, 0.5, 0.9),
      ramp: k.random() < 0.4 ? Ramp.Floe : Ramp.Foam,
    });
  }
}

/** Seconds a ship takes over one step in the ice (Winter.ts, engine). */
export const WARSHIP_STEP = 6 * TICK;
