/**
 * What each kind of front looks like, square by square, once a tick:
 * `FrontLines` says how hard they fight, these say how it shows.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import type { Kitchen, Rgb } from "./recipes";
import { sparks, smoke } from "./recipes";

const TAU = Math.PI * 2;

/** One square of front, as the recipes need it. */
export interface Clash {
  /** Where the line is, tiles. */
  x: number;
  y: number;
  /** Way the line moves, radians. */
  way: number;
  /** 0..1. */
  heat: number;
  /** Share of the taker's side, 0..1. */
  balance: number;
  /** Largest burst there is room for, tiles. */
  room: number;
  taker: Rgb;
  loser: Rgb;
}

function between(k: Kitchen, lo: number, hi: number): number {
  return lo + (hi - lo) * k.random();
}

/** True `p` times out of one, thinned out on a slow PC. */
function chance(k: Kitchen, p: number): boolean {
  return k.random() < p * (0.35 + 0.65 * k.density);
}

/** A place along the line, up to `wide` tiles to either side. */
function along(k: Kitchen, c: Clash, wide: number): [number, number] {
  const t = between(k, -wide, wide);
  return [
    c.x - Math.sin(c.way) * t + between(k, -0.6, 0.6),
    c.y + Math.cos(c.way) * t + between(k, -0.6, 0.6),
  ];
}

/** Rifle fire across the line: from the taker, or back from the other side. */
export function volley(
  k: Kitchen,
  c: Clash,
  shots: number,
  wide: number,
): void {
  const [x, y] = along(k, c, wide);
  const reply = k.random() > c.balance;
  const way = c.way + (reply ? Math.PI : 0) + between(k, -0.3, 0.3);
  const cx = Math.cos(way);
  const cy = Math.sin(way);
  const far = between(k, 2.4, 4);
  const speed = between(k, 26, 36);
  // The muzzle, then the shots, then what they hit.
  k.particle({
    x: x - cx * far,
    y: y - cy * far,
    life: 0.14,
    size: 1,
    ramp: Ramp.Tracer,
  });
  for (let i = 0; i < shots; i++) {
    k.particle({
      x: x - cx * far,
      y: y - cy * far,
      vx: cx * speed,
      vy: cy * speed,
      delay: i * 0.07,
      life: (far * between(k, 1.4, 2)) / speed,
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
  k.particle({
    x: x + cx * far * 0.7,
    y: y + cy * far * 0.7,
    vz: 2.4,
    delay: (far * 1.6) / speed,
    life: 0.5,
    size: 0.5,
    ramp: k.random() < 0.5 ? Ramp.Spark : Ramp.Dust,
  });
}

/** A shell in a high arc from one side, and what it does on landing. */
function mortar(
  k: Kitchen,
  fromX: number,
  fromY: number,
  x: number,
  y: number,
  size: number,
): void {
  const flight = between(k, 0.55, 0.85);
  const gravity = 34;
  for (let i = 0; i < 3; i++) {
    k.particle({
      x: fromX,
      y: fromY,
      vx: (x - fromX) / flight,
      vy: (y - fromY) / flight,
      vz: (gravity * flight) / 2,
      gravity,
      delay: i * 0.035,
      life: flight,
      size: i === 0 ? 1 : 0.5,
      ramp: i === 0 ? Ramp.Tracer : Ramp.Smoke,
    });
  }
  burst(k, x, y, size, flight);
}

function burst(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  delay = 0,
): void {
  k.blast({
    kind: BlastKind.Burst,
    x,
    y,
    size,
    life: 0.5 + size * 0.09,
    delay,
  });
  k.flash(x, y, 5 + size * 3, 0.35, delay);
  sparks(k, x, y, 1 + size, 1.6 + size * 0.9, delay);
}

/** Fire that stays on the ground, and what rises from it. */
function burning(k: Kitchen, c: Clash, n: number, wide: number): void {
  for (let i = 0; i < n; i++) {
    const [x, y] = along(k, c, wide);
    k.particle({
      x,
      y,
      vz: between(k, 0.2, 1.1),
      life: between(k, 0.9, 2),
      size: between(k, 0.6, 1.2),
      ramp: Ramp.Fire,
    });
    if (k.random() < 0.4) {
      k.particle({
        x,
        y,
        vx: between(k, -0.8, 1.6),
        vz: between(k, 2.5, 6),
        gravity: -1,
        life: between(k, 0.8, 1.7),
        size: 0.5,
        ramp: Ramp.Spark,
      });
    }
  }
}

/**
 * Nobody resists: boots raise a little dust, and now and then a pennant goes
 * up in the new owner's colour. Always there, never loud.
 */
export function advance(k: Kitchen, c: Clash): void {
  const cx = Math.cos(c.way);
  const cy = Math.sin(c.way);
  if (chance(k, 0.45)) {
    const [x, y] = along(k, c, 3);
    k.particle({
      x,
      y,
      vx: cx * 1.6,
      vy: cy * 1.6,
      vz: 0.8,
      drag: 1.5,
      life: between(k, 0.5, 1),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: Ramp.Dust,
    });
  }
  if (chance(k, 0.05)) pennant(k, c.x - cx * 0.5, c.y - cy * 0.5, c.taker);
}

/** A mast, and three waving pixels of cloth. */
export function pennant(
  k: Kitchen,
  x: number,
  y: number,
  color: Rgb,
  delay = 0,
  life = 1.5,
): void {
  for (let i = 0; i < 4; i++) {
    k.particle({
      x,
      y,
      z: i * 0.5,
      delay: delay + i * 0.05,
      life: life - i * 0.05,
      size: 0.5,
      ramp: Ramp.Foam,
    });
  }
  for (let i = 0; i < 6; i++) {
    k.particle({
      x: x + 0.5 + (i % 3) * 0.5,
      y,
      z: 1.5 + (i < 3 ? 0 : 0.5) - (i % 3 === 1 ? 0.25 : 0),
      vx: 0.12,
      delay: delay + 0.22 + (i % 3) * 0.05,
      life: life - 0.3,
      size: 0.6,
      ramp: Ramp.Country,
      color,
    });
  }
}

/** A few men shooting at each other. */
export function skirmish(k: Kitchen, c: Clash): void {
  if (chance(k, 0.18 + c.heat * 0.5))
    volley(k, c, (1 + k.random() * 2) | 0, 3.5);
  if (chance(k, 0.1 + c.heat * 0.3)) {
    const [x, y] = along(k, c, 3.5);
    sparks(k, x, y, 2, 2);
  }
  if (chance(k, 0.05)) {
    const [x, y] = along(k, c, 3);
    smoke(k, x, y, 1, 1, 1.4);
  }
}

/** Volleys both ways, shells in high arcs, smoke over the line. */
export function battle(k: Kitchen, c: Clash): void {
  const volleys = 1 + Math.floor(c.heat * 2.4);
  for (let i = 0; i < volleys; i++) {
    if (chance(k, 0.5)) volley(k, c, 2 + ((k.random() * 3) | 0), 4);
  }
  if (chance(k, 0.02 + c.heat * 0.11)) shelling(k, c, 6);
  if (chance(k, 0.08 + c.heat * 0.16)) {
    const [x, y] = along(k, c, 4);
    sparks(k, x, y, 2 + c.heat * 3, 2.4);
  }
  if (chance(k, 0.03 + c.heat * 0.1)) {
    const [x, y] = along(k, c, 4);
    smoke(k, x, y, 1.5, 1.2 + c.heat * 0.5, 1.8);
  }
}

function shelling(k: Kitchen, c: Clash, range: number): void {
  const [x, y] = along(k, c, 3.5);
  const side = k.random() < c.balance ? 1 : -1;
  const cx = Math.cos(c.way) * side;
  const cy = Math.sin(c.way) * side;
  const size = Math.max(1.1, c.room * between(k, 0.45, 0.8));
  mortar(
    k,
    x - cx * range,
    y - cy * range,
    x + cx * between(k, 0.5, 2.5),
    y + cy * between(k, 0.5, 2.5),
    size,
  );
}

/** The line gives way: a wedge in the taker's colour, dust flying behind. */
export function breakthrough(k: Kitchen, c: Clash): void {
  const cx = Math.cos(c.way);
  const cy = Math.sin(c.way);
  if (chance(k, 0.3)) {
    // The spearhead: an arrow of pixels that rushes forward.
    for (let i = -3; i <= 3; i++) {
      const back = Math.abs(i) * 0.75;
      k.particle({
        x: c.x - cx * (2 + back) - cy * i * 0.75,
        y: c.y - cy * (2 + back) + cx * i * 0.75,
        vx: cx * 13,
        vy: cy * 13,
        drag: 1.4,
        life: 0.6,
        size: i === 0 ? 1.5 : 1,
        ramp: Ramp.Country,
        // Its colour is already on the ground there: lighter, to stand out.
        color: [
          0.55 + c.taker[0] * 0.45,
          0.55 + c.taker[1] * 0.45,
          0.55 + c.taker[2] * 0.45,
        ],
      });
    }
  }
  for (let i = 0; i < 2; i++) {
    if (!chance(k, 0.7)) continue;
    const [x, y] = along(k, c, 3);
    k.particle({
      x: x - cx * 1.5,
      y: y - cy * 1.5,
      vx: cx * between(k, 5, 11),
      vy: cy * between(k, 5, 11),
      vz: 0.8,
      drag: 2,
      life: between(k, 0.5, 1),
      size: between(k, 0.7, 1.5),
      ramp: Ramp.Dust,
    });
  }
  if (chance(k, 0.3 + c.heat * 0.4)) volley(k, c, 3, 3.5);
  if (chance(k, 0.05 + c.heat * 0.12)) {
    burst(
      k,
      c.x + cx * between(k, 1, 4),
      c.y + cy * between(k, 1, 4),
      Math.max(1.1, c.room * between(k, 0.4, 0.75)),
    );
  }
}

/** Guns against walls: shells rain on the fort, which answers in fans. */
export function siege(
  k: Kitchen,
  c: Clash,
  fortX: number,
  fortY: number,
): void {
  const toFort = Math.atan2(fortY - c.y, fortX - c.x);
  const far = Math.hypot(fortX - c.x, fortY - c.y);
  if (chance(k, 0.07 + c.heat * 0.13)) {
    const size = Math.max(1.1, Math.min(3.4, c.room * between(k, 0.45, 0.8)));
    mortar(
      k,
      c.x - Math.cos(toFort) * 5,
      c.y - Math.sin(toFort) * 5,
      fortX + between(k, -2.5, 2.5),
      fortY + between(k, -2, 2),
      size,
    );
  }
  if (chance(k, 0.12 + c.heat * 0.2)) {
    // A machine gun sweeping: five shots in a fan.
    const way = toFort + Math.PI + between(k, -0.35, 0.35);
    const swing = k.random() < 0.5 ? 0.09 : -0.09;
    for (let i = 0; i < 6; i++) {
      const a = way + (i - 2.5) * swing;
      k.particle({
        x: fortX + Math.cos(a) * 1.5,
        y: fortY + Math.sin(a) * 1.5,
        vx: Math.cos(a) * 30,
        vy: Math.sin(a) * 30,
        delay: i * 0.05,
        life: Math.min(0.8, (far * 1.15) / 30),
        size: 0.5,
        ramp: Ramp.Tracer,
      });
    }
    k.flash(fortX, fortY, 6, 0.3);
  }
  if (chance(k, 0.18)) smoke(k, fortX, fortY, 1.2, 1.4, 2);
  if (c.heat > 0.3) battle(k, { ...c, heat: c.heat * 0.7 });
  else skirmish(k, c);
}

/** Both throw in all they have: the line itself burns. */
export function furnace(k: Kitchen, c: Clash): void {
  battle(k, c);
  burning(k, c, 1 + (k.random() < 0.5 * k.density ? 1 : 0), 4);
  if (chance(k, 0.09)) {
    const [x, y] = along(k, c, 4);
    burst(k, x, y, Math.max(1.1, c.room * between(k, 0.35, 0.65)));
  }
  if (chance(k, 0.1)) {
    const [x, y] = along(k, c, 4);
    smoke(k, x, y, 1.5, 1.6, 2.4);
  }
}

/**
 * The hottest place of a war: glowing ground, a tall column of black smoke
 * and the largest explosions. Seen from afar, it is what is left to see.
 * `least`: a size that shows at this zoom, tiles.
 */
export function heart(
  k: Kitchen,
  c: Clash,
  ticks: number,
  least: number,
): void {
  const size = Math.max(least, c.room * (0.85 + 0.6 * c.heat));
  if (ticks % 9 === 0) {
    const [x, y] = along(k, c, Math.min(4, size));
    burst(k, x, y, size * between(k, 0.75, 1.1));
  }
  if (ticks % 22 === 0) {
    k.blast({
      kind: BlastKind.Molten,
      x: c.x,
      y: c.y,
      size: size * 1.25,
      life: 4,
    });
    k.flash(c.x, c.y, size * 5, 2.4);
  }
  for (let i = 0; i < 4; i++) {
    if (k.random() > 0.25 + 0.65 * k.density) continue;
    k.particle({
      x: c.x + between(k, -0.35, 0.35) * size,
      y: c.y + between(k, -0.2, 0.2) * size,
      vx: between(k, 0.5, 1.5),
      vz: size * between(k, 0.9, 1.9),
      drag: 0.35,
      life: between(k, 1.6, 3.4),
      size: Math.max(least * 0.2, Math.min(1.5, size * between(k, 0.15, 0.35))),
      ramp: i === 0 ? Ramp.Fire : Ramp.Smoke,
    });
  }
  if (chance(k, 0.35)) {
    const a = k.random() * TAU;
    k.particle({
      x: c.x,
      y: c.y,
      vx: Math.cos(a) * size * 1.4,
      vy: Math.sin(a) * size,
      vz: size * between(k, 1.4, 2.6),
      gravity: size * 2.4,
      life: between(k, 0.8, 1.4),
      size: Math.max(0.5, least * 0.2),
      ramp: Ramp.Spark,
    });
  }
}
