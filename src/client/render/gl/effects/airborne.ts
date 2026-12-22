/**
 * Troops dropped from the sky. The plane doesn't stop: it flies on over the
 * drop zone and climbs away (Ending.Leaves) while its men jump behind it, a
 * whole field of canopies in their country's colours. Coloured smoke marks the
 * place; once down, they fight.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import type { Drawn } from "../units/UnitLooks";
import { on } from "./movements";
import { between, count, type Kitchen, type Rgb, sparks, TAU } from "./recipes";

/** How the plane goes on: tiles, and the seconds it takes. */
export const FLIES_ON = { way: 78, seconds: 4.2 } as const;

/** The drop zone, tiles: along the plane's way, and across it. */
const LONG = 48;
const WIDE = 30;
/** How far the ripples run, tiles, and the share left clear in the middle. */
export const BEACON = 92;
const CLEAR = 0.36;
/** Every canopy shows from this zoom on (CSS pixels a tile); farther, fewer. */
const ALL_FROM = 4.4;
const SMOKE_FROM = 2.6;
const CORNERS = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;
/** The place falls here on its length: a little after it opens. */
const EARLY = 0.42;

/**
 * `crowd`: how many other planes drop over the same land right now; the more
 * there are, the fewer canopies each of them needs. `zoom`: CSS pixels a tile.
 */
export function paradrop(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { length }: Drawn,
  color: Rgb,
  crowd: number,
  zoom: number,
): void {
  const at = (along: number, across: number) =>
    on(x, y, heading, along, across);
  const speed = FLIES_ON.way / FLIES_ON.seconds;
  /** When the plane is over a place of its way. */
  const passes = (along: number) => 0.15 + Math.max(0, along + 8) / speed;

  const men = Math.max(8, count(k, 34 / Math.sqrt(1 + crowd)));
  const spots: Spot[] = [];
  for (let i = 0; i < men; i++) {
    // Four files, those in the middle longer.
    const file = (i % 4) - 1.5;
    const t = (i + 0.5) / men;
    const along = (t - EARLY) * LONG * (Math.abs(file) < 1 ? 1.12 : 0.88);
    const spot = at(
      along + between(k, -1.2, 1.2),
      file * WIDE * 0.27 + between(k, -2.2, 2.2),
    );
    spots.push({ ...spot, delay: passes(along) + between(k, 0, 0.35) });
  }
  // From afar there is only room for some of them: well apart.
  spread(spots).forEach(({ x, y, delay }, rank) => {
    const size = between(k, 1.75, 2.45);
    const from = rank === 0 ? 0 : ALL_FROM * Math.cbrt(rank / men);
    lands(k, { x, y }, size, between(k, 4, 5.4), delay, color, from);
  });
  // The men tumbling out of its doors.
  for (let i = count(k, 40, 8); i > 0; i--) {
    const along = (k.random() - EARLY) * LONG;
    const side = i % 2 === 0 ? 1 : -1;
    k.particle({
      ...at(along, side * length * 0.12),
      vx: -Math.sin(heading) * side * between(k, 2, 6),
      vy: Math.cos(heading) * side * between(k, 2, 6),
      drag: 1.6,
      delay: passes(along),
      life: between(k, 0.4, 0.8),
      size: 0.5,
      ramp: Ramp.Country,
      color,
    });
  }

  // Smoke of their colour at the four corners, as long as they come down; from
  // afar it would only be specks among the canopies.
  const corners = zoom < SMOKE_FROM ? [] : CORNERS;
  for (const [a, b] of corners) {
    const flare = at(a * LONG * 0.5 + LONG * (0.5 - EARLY), b * WIDE * 0.62);
    k.flash(flare.x, flare.y, 9, 4.5, 0.2);
    for (let i = count(k, 74, 8); i > 0; i--) {
      const t = k.random();
      k.particle({
        x: flare.x + between(k, -0.4, 0.4),
        y: flare.y,
        vx: between(k, 0.6, 2.6),
        vz: between(k, 4, 9),
        drag: 0.5,
        delay: 0.2 + t * 4.2,
        life: between(k, 1.2, 2.9),
        size: between(k, 1, 2.4),
        ramp: i % 4 === 0 ? Ramp.Smoke : Ramp.Country,
        color,
      });
    }
    sparks(k, flare.x, flare.y, 5, 3, 0.2);
  }

  // On the ground: they open fire all round.
  for (let i = count(k, 60, 10); i > 0; i--) {
    const spot = at((k.random() - EARLY) * LONG, between(k, -0.5, 0.5) * WIDE);
    const a = k.random() * TAU;
    k.particle({
      ...spot,
      vx: Math.cos(a) * 26,
      vy: Math.sin(a) * 26,
      delay: between(k, 4.4, 8),
      life: between(k, 0.18, 0.34),
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
}

/**
 * Pale ripples far around a drop, under everything: plain from afar, hardly
 * there up close, and none where the canopies are.
 */
export function dropBeacon(k: Kitchen, x: number, y: number, color: Rgb): void {
  const size = BEACON;
  k.blast({
    kind: BlastKind.Beacon,
    ...{ x, y, size, color },
    life: 7.5,
    angle: CLEAR,
  });
}

interface Spot {
  x: number;
  y: number;
  delay: number;
}

/** The same places, each next one the farthest from those before it. */
export function spread<T extends { x: number; y: number }>(
  spots: readonly T[],
): T[] {
  if (spots.length === 0) return [];
  const left = [...spots];
  const x = left.reduce((sum, s) => sum + s.x, 0) / left.length;
  const y = left.reduce((sum, s) => sum + s.y, 0) / left.length;
  const middle = left.reduce((a, b) =>
    Math.hypot(a.x - x, a.y - y) <= Math.hypot(b.x - x, b.y - y) ? a : b,
  );
  const out: T[] = [];
  const far = new Map(left.map((s) => [s, Infinity]));
  let next = middle;
  while (far.size > 0) {
    out.push(next);
    far.delete(next);
    let best = -1;
    for (const [s, was] of far) {
      const d = Math.min(was, Math.hypot(s.x - next.x, s.y - next.y));
      far.set(s, d);
    }
    for (const [s, d] of far) {
      if (d > best) {
        best = d;
        next = s;
      }
    }
  }
  return out;
}

/** One canopy, from the sky to the dust it raises. */
function lands(
  k: Kitchen,
  at: { x: number; y: number },
  size: number,
  life: number,
  delay: number,
  color: Rgb,
  from: number,
): void {
  k.blast({
    kind: BlastKind.Canopy,
    ...at,
    size,
    life,
    delay,
    color,
    angle: from,
  });
  for (let d = count(k, 6, 2); d > 0; d--) {
    const a = k.random() * TAU;
    const v = size * between(k, 0.7, 1.7);
    k.particle({
      ...at,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.65,
      vz: 0.6,
      drag: 1.7,
      delay: delay + life * CANOPY_DOWN,
      life: between(k, 0.5, 1.1),
      size: 1,
      ramp: Ramp.Dust,
    });
  }
}

/** Share of its life after which a canopy is down (canopy(), blast.frag). */
const CANOPY_DOWN = 0.74;
