/**
 * What flies about a military bridge: spray when a pier goes down, dust under
 * the planks, shots where two armies meet on the deck, and its fall.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import { type Clash, volley } from "./battle";
import { between, count, type Kitchen, smoke, sparks } from "./recipes";
import { Grade, GRADE_FROM } from "./warHeat";

/** Half the deck, tiles. */
const DECK = 0.9;

/** A pier comes down on the bottom. */
export function pierDown(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Splash, x, y, size: 1.8, life: 0.9 });
}

/** A section of planks falls in place. */
export function planksDown(k: Kitchen, x: number, y: number): void {
  for (let i = count(k, 3, 1); i > 0; i--) {
    k.particle({
      x: x + between(k, -DECK, DECK),
      y: y + between(k, -DECK, DECK),
      vx: between(k, -0.6, 0.9),
      vz: between(k, 0.5, 1.4),
      drag: 1.5,
      life: between(k, 0.35, 0.7),
      size: 0.5,
      ramp: Ramp.Dust,
    });
  }
}

/** Two armies meet on the deck, a tick of it: shots along it, both ways. */
export function brawl(k: Kitchen, c: Clash): void {
  const dice = () => k.random() / (0.35 + 0.65 * k.density);
  const shots = 1 + Math.floor(c.heat * 3);
  if (dice() < 0.28 + c.heat * 0.5) volley(k, c, shots, DECK);
  if (dice() < 0.1 + c.heat * 0.25) sparks(k, c.x, c.y, 2 + c.heat * 2, 1.6);
  if (c.heat < GRADE_FROM[Grade.Battle]) return;
  if (dice() < 0.06 + c.heat * 0.1) smoke(k, c.x, c.y, 1, 1, 1.6);
  // One that goes over the rail.
  if (dice() < 0.05) {
    const side = k.random() < 0.5 ? 1 : -1;
    k.blast({
      kind: BlastKind.Splash,
      x: c.x - Math.sin(c.way) * side * 2.4,
      y: c.y + Math.cos(c.way) * side * 2.4 + 0.6,
      size: 1.1,
      life: 0.7,
    });
  }
}

/** Its back snaps. */
export function backSnaps(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 3.4, life: 0.7 });
  k.flash(x, y, 10, 0.5);
  sparks(k, x, y, 14, 4.5);
  smoke(k, x, y, 5, 1.4, 2);
  // Planks thrown up, that turn over and come down.
  for (let i = count(k, 16, 5); i > 0; i--) {
    const a = k.random() * Math.PI * 2;
    k.particle({
      x,
      y,
      vx: Math.cos(a) * between(k, 1.5, 6),
      vy: Math.sin(a) * between(k, 1, 4),
      vz: between(k, 4, 9),
      gravity: 14,
      life: between(k, 0.7, 1.2),
      size: between(k, 0.5, 1),
      ramp: Ramp.Dust,
    });
  }
}

/** What was in the middle hits the water, from (x0, y0) to (x1, y1). */
export function middleSinks(
  k: Kitchen,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): void {
  for (let i = 0; i < 4; i++) {
    const t = (i + 0.5) / 4;
    k.blast({
      kind: BlastKind.Splash,
      x: x0 + (x1 - x0) * t + between(k, -0.4, 0.4),
      y: y0 + (y1 - y0) * t + between(k, -0.2, 0.6),
      size: between(k, 2, 3.4),
      life: between(k, 0.9, 1.4),
      delay: 0.07 * ((i * 2) % 4),
    });
  }
}

/** What was hit burns, then smokes, a tick of it; `left`: 1 at first, 0 at
 *  the end. */
export function smoulders(
  k: Kitchen,
  x: number,
  y: number,
  left: number,
): void {
  const dice = () => k.random() / (0.35 + 0.65 * k.density);
  if (dice() < 0.1 + 0.4 * left) smoke(k, x, y, 1, 1.2, 2.6);
  if (left < 0.55 || dice() > left * 0.7) return;
  k.particle({
    x: x + between(k, -DECK, DECK),
    y: y + between(k, -0.5, 0.5),
    vx: between(k, -0.2, 0.5),
    vz: between(k, 1, 2.6),
    drag: 0.6,
    life: between(k, 0.4, 0.8),
    size: between(k, 0.5, 1.2),
    ramp: Ramp.Fire,
  });
}

/** Someone welds a new beam in place, a tick of it. */
export function mends(k: Kitchen, x: number, y: number): void {
  if (k.random() > 0.12 * k.density) return;
  const n = count(k, 5, 2);
  for (let i = 0; i < n; i++) {
    k.particle({
      x,
      y,
      vx: between(k, -2, 2),
      vz: between(k, 0.6, 2.6),
      gravity: 9,
      delay: i * 0.05,
      life: between(k, 0.25, 0.5),
      size: 0.5,
      ramp: Ramp.Spark,
    });
  }
}
