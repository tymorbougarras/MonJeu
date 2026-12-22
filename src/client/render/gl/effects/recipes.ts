/**
 * What each effect is made of: which blasts, how many sparks, how much smoke.
 * No WebGL here and no game state: a recipe is given a place, a size and a
 * colour, and hands particles and blasts to the kitchen.
 */

import { BlastKind, type Blast } from "../passes/BlastPass";
import { Ramp, type Particle } from "../passes/ParticlePass";

export type Rgb = readonly [number, number, number];

/** Where the recipes send what they make. */
export interface Kitchen {
  particle(p: Particle): void;
  blast(b: Blast): void;
  /** Light on the night side: radius in tiles, seconds. */
  flash(x: number, y: number, radius: number, life: number): void;
  /** 0..1: how generous to be with particles. */
  readonly density: number;
  /** Mushroom clouds, the dearest thing to draw. */
  readonly clouds: boolean;
  readonly random: () => number;
}

const TAU = Math.PI * 2;
/** No single particle is bigger than this, tiles: they stay pixels. */
const CHUNK = 2.6;

function between(k: Kitchen, lo: number, hi: number): number {
  return lo + (hi - lo) * k.random();
}

/** `n` thinned out by the density, never less than `least`. */
function count(k: Kitchen, n: number, least = 0): number {
  const want = n * k.density;
  const whole = Math.floor(want);
  return Math.max(least, whole + (k.random() < want - whole ? 1 : 0));
}

/** Sparks thrown up and out, falling back in arcs, each with its tail. */
export function sparks(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
  delay = 0,
): void {
  const tail = k.density > 0.5 ? 3 : 2;
  for (let i = count(k, n); i > 0; i--) {
    const a = k.random() * TAU;
    const v = reach * between(k, 0.45, 1.9);
    const spark: Particle = {
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8,
      vz: reach * between(k, 0.7, 2.4),
      gravity: reach * 3,
      drag: 0.5,
      delay: delay + k.random() * 0.08,
      life: between(k, 0.5, 1.5),
      size: Math.min(
        CHUNK * 0.8,
        Math.max(0.5, reach * between(k, 0.02, 0.05)),
      ),
      ramp: Ramp.Spark,
    };
    // The tail: the same flight a moment later, thinner.
    for (let t = tail - 1; t > 0; t--) {
      k.particle({
        ...spark,
        delay: spark.delay! + t * 0.035,
        life: spark.life * 0.85,
        size: spark.size * (1 - t * 0.3),
      });
    }
    k.particle(spark);
  }
}

/** Smoke that climbs and leans with the wind. */
export function smoke(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  size: number,
  seconds: number,
  delay = 0,
): void {
  for (let i = count(k, n); i > 0; i--) {
    k.particle({
      x: x + between(k, -0.6, 0.6) * size,
      y: y + between(k, -0.3, 0.3) * size,
      vx: between(k, 0.2, 1.4),
      vz: between(k, 1.6, 4.2),
      drag: 0.6,
      delay: delay + (k.random() * seconds) / 2,
      life: seconds * between(k, 0.5, 1),
      size: size * between(k, 0.5, 1),
      ramp: Ramp.Smoke,
    });
  }
}

/** Burning debris, heavier and slower than the sparks, smoking behind. */
function debris(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
): void {
  for (let i = count(k, n); i > 0; i--) {
    const a = k.random() * TAU;
    const v = reach * between(k, 0.5, 1.5);
    const chunk: Particle = {
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8,
      vz: reach * between(k, 0.8, 1.7),
      gravity: reach * 1.9,
      life: between(k, 1, 2.1),
      size: Math.min(CHUNK, Math.max(1, reach * between(k, 0.04, 0.085))),
      ramp: Ramp.Fire,
    };
    k.particle({ ...chunk, delay: 0.09, size: 1, ramp: Ramp.Smoke });
    k.particle({ ...chunk, delay: 0.045, size: chunk.size * 0.7 });
    k.particle(chunk);
  }
}

/** Dust pushed along the ground by a wave. */
function dustRing(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
): void {
  for (let i = count(k, n); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x: x + Math.cos(a) * reach * 0.5,
      y: y + Math.sin(a) * reach * 0.5,
      vx: Math.cos(a) * reach * 1.7,
      vy: Math.sin(a) * reach * 1.7,
      vz: 0.8,
      drag: 1.7,
      delay: 0.15,
      life: between(k, 0.9, 1.9),
      size: Math.min(CHUNK, Math.max(1, reach * between(k, 0.03, 0.07))),
      ramp: Ramp.Dust,
    });
  }
}

/** Embers that rain long after. */
function emberRain(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
  pace: number,
): void {
  for (let i = count(k, n); i > 0; i--) {
    const a = k.random() * TAU;
    const r = reach * Math.sqrt(k.random()) * 1.1;
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: between(k, 0.5, 2),
      z: reach * between(k, 0.6, 1.5),
      vz: -reach * between(k, 0.2, 0.42),
      delay: between(k, 1.2, 4) / pace,
      life: between(k, 1.4, 2.6),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: k.random() < 0.6 ? Ramp.Fire : Ramp.Spark,
    });
  }
}

/** The hydrogen bomb: a great slow wave, a second one, a mushroom cloud. */
export function hydrogenBomb(
  k: Kitchen,
  x: number,
  y: number,
  reach: number,
): void {
  const pace = 0.6;
  k.blast({
    kind: BlastKind.Ground,
    x,
    y,
    size: reach,
    life: 2.6 / pace,
    pace,
  });
  k.flash(x, y, reach * 3.2, 2.4 / pace);
  if (k.clouds) {
    k.blast({
      kind: BlastKind.Cloud,
      x,
      y,
      size: reach * 0.55,
      life: 7.5 / pace,
      pace,
      delay: 0.2 / pace,
    });
  }
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: reach * 2.1,
    life: 2.4,
    delay: 0.55,
    color: [1, 0.86, 0.6],
  });
  sparks(k, x, y, 110, reach);
  debris(k, x, y, 38, reach);
  dustRing(k, x, y, 52, reach);
  emberRain(k, x, y, 90, reach, pace);
}

/** The atom bomb: a dome of fire that closes, then smoke rolling out. */
export function atomBomb(
  k: Kitchen,
  x: number,
  y: number,
  reach: number,
): void {
  k.blast({
    kind: BlastKind.Ground,
    x,
    y,
    size: reach,
    life: 2.4,
    pace: 1.1,
    color: [0.85, 1, 1],
  });
  k.blast({
    kind: BlastKind.Dome,
    x,
    y,
    size: reach * 0.95,
    life: k.clouds ? 6 : 2.6,
    delay: 0.12,
  });
  k.flash(x, y, reach * 3.2, 2.2);
  sparks(k, x, y, 62, reach);
  // As the dome opens, its fire goes up in one breath.
  for (let i = count(k, 80, 8); i > 0; i--) {
    const a = k.random() * TAU;
    const r = reach * 0.6 * k.random();
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r * 0.45,
      z: reach * between(k, 0.1, 0.6),
      vx: Math.cos(a) * 2 + 1,
      vz: reach * between(k, 0.35, 1.25),
      drag: 1.1,
      delay: between(k, 1.4, 2.5),
      life: between(k, 0.8, 1.9),
      size: k.random() < 0.4 ? 2 : 1,
      ramp: k.random() < 0.75 ? Ramp.Fire : Ramp.Smoke,
    });
  }
  debris(k, x, y, 18, reach);
  dustRing(k, x, y, 24, reach);
  emberRain(k, x, y, 26, reach, 1);
}

/**
 * One of a MIRV's many warheads. The sky falls on a country: a spear of
 * light, the ground in blades of fire, and a crack that joins its neighbours'.
 */
export function warhead(
  k: Kitchen,
  x: number,
  y: number,
  reach: number,
  overLand: boolean,
): void {
  const size = reach * between(k, 0.8, 1.15);
  k.blast({ kind: BlastKind.Lance, x, y, size, life: 1.5 });
  k.flash(x, y, reach * 2.4, 1.1);
  sparks(k, x, y, 9, reach * 0.9, 0.13);
  if (!overLand) {
    k.blast({
      kind: BlastKind.Splash,
      x,
      y,
      size: size * 0.7,
      life: 1.6,
      delay: 0.2,
    });
    return;
  }
  k.blast({
    kind: BlastKind.Molten,
    x,
    y,
    size: size * 1.1,
    life: between(k, 6, 9),
    delay: 0.16,
  });
  // Fire climbing off the cracks for as long as they glow.
  for (let i = count(k, 12); i > 0; i--) {
    const a = k.random() * TAU;
    const r = size * Math.sqrt(k.random()) * 0.8;
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: between(k, 0.4, 1.6),
      vz: between(k, 3, 9),
      drag: 0.5,
      delay: between(k, 0.3, 4.5),
      life: between(k, 0.8, 1.8),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: k.random() < 0.7 ? Ramp.Fire : Ramp.Smoke,
    });
  }
}

/** A MIRV opens high above: a star, and its warheads streaking away. */
export function mirvOpens(k: Kitchen, x: number, y: number): void {
  k.flash(x, y, 60, 1.4);
  k.blast({ kind: BlastKind.Burst, x, y, size: 9, life: 0.7 });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: 34,
    life: 1.1,
    color: [1, 0.95, 0.82],
  });
  const rays = Math.max(12, Math.round(40 * k.density));
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * TAU + k.random() * 0.1;
    const v = between(k, 40, 75);
    for (let t = 0; t < 4; t++) {
      k.particle({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7,
        drag: 0.9,
        delay: t * 0.03,
        life: 0.9 - t * 0.12,
        size: t === 0 ? 1.5 : 1,
        ramp: Ramp.Spark,
      });
    }
  }
}

/**
 * The last of the warheads is down: everything they lit goes up at once.
 * `size`: how far from the middle they fell.
 */
export function firestorm(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
): void {
  for (const [wide, delay, tint] of [
    [1.7, 0, [1, 0.93, 0.78]],
    [1.35, 0.3, [1, 0.6, 0.28]],
    [1, 0.6, [0.76, 0.23, 0.17]],
  ] as const) {
    k.blast({
      kind: BlastKind.Nova,
      x,
      y,
      size: size * wide,
      life: 2.6,
      delay,
      angle: 1,
      color: tint,
    });
  }
  k.flash(x, y, size * 2.2, 3.2);
  for (let i = count(k, 420, 30); i > 0; i--) {
    const a = k.random() * TAU;
    const r = size * Math.sqrt(k.random());
    const far = 1 - r / size;
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r * 0.8,
      // Drawn in toward the middle, then up.
      vx: -Math.cos(a) * r * 0.28 + 1.5,
      vy: -Math.sin(a) * r * 0.2,
      vz: size * (0.12 + 0.4 * far) * between(k, 0.6, 1.4),
      drag: 0.35,
      delay: between(k, 0, 1.8),
      life: between(k, 1.6, 3.4),
      size: k.random() < 0.35 ? 2 : 1,
      ramp: k.random() < 0.72 ? Ramp.Fire : Ramp.Smoke,
    });
  }
}

/** A submarine's or a bomber's: short and sharp, `heading` its way in. */
export function strike(
  k: Kitchen,
  x: number,
  y: number,
  reach: number,
  heading?: number,
): void {
  k.blast({
    kind: BlastKind.Ground,
    x,
    y,
    size: reach,
    life: 1.5,
    pace: 1.8,
    color: [0.8, 1, 1],
  });
  k.blast({ kind: BlastKind.Burst, x, y, size: reach * 0.85, life: 1.1 });
  k.flash(x, y, reach * 3, 1);
  smoke(k, x, y, 16, reach * 0.34, 3, 0.25);
  sparks(k, x, y, 24, reach);
  debris(k, x, y, 6, reach);
  if (heading === undefined) return;
  // Earth thrown on, the way it came in.
  for (let i = count(k, 22); i > 0; i--) {
    const a = heading + between(k, -0.5, 0.5);
    const v = reach * between(k, 1, 3);
    k.particle({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: reach * between(k, 0.4, 1.3),
      gravity: reach * 2.4,
      life: between(k, 0.6, 1.2),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: i % 3 === 0 ? Ramp.Fire : Ramp.Dust,
    });
  }
}

/** A bomb or a plane stopped in the air. */
export function shotDown(k: Kitchen, x: number, y: number, size: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size, life: 0.9 });
  k.flash(x, y, size * 3, 0.8);
  sparks(k, x, y, 26, size * 1.5);
  smoke(k, x, y, 5, size * 0.35, 1.6, 0.2);
}

/** A plane that goes down trailing fire, then hits. */
export function planeFalls(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  heading: number,
  overLand: boolean,
): void {
  shotDown(k, x, y, size);
  const fall = 1.1;
  const speed = 7;
  const dx = Math.cos(heading) * speed;
  const dy = Math.sin(heading) * speed;
  for (let i = count(k, 22, 4); i > 0; i--) {
    const at = (k.random() * fall * 22) / 22;
    k.particle({
      x: x + dx * at,
      y: y + dy * at,
      vx: between(k, -0.5, 0.5),
      vz: between(k, 0.5, 2),
      delay: at,
      life: between(k, 0.5, 1.3),
      size: between(k, 0.6, 1.4),
      ramp: i % 3 === 0 ? Ramp.Smoke : Ramp.Fire,
    });
  }
  k.blast({
    kind: overLand ? BlastKind.Burst : BlastKind.Splash,
    x: x + dx * fall,
    y: y + dy * fall,
    size: size * 0.9,
    life: overLand ? 0.8 : 1.1,
    delay: fall,
  });
}

/** A ship hit for the last time: it blows up, breaks in two and goes down. */
export function shipSinks(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  heading: number,
  color: Rgb,
): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: size * 0.85, life: 1 });
  k.blast({
    kind: BlastKind.Wreck,
    x,
    y,
    size,
    life: 3.2,
    angle: heading,
    color,
    delay: 0.12,
  });
  k.blast({
    kind: BlastKind.Splash,
    x,
    y,
    size: size * 1.15,
    life: 1.5,
    delay: 0.1,
  });
  k.flash(x, y, size * 3.5, 1.1);
  sparks(k, x, y, 14 + size * 2.5, size * 1.6);
  smoke(k, x, y, 6 + size, size * 0.28, 2.6, 0.3);
  if (size >= 8) {
    // A great ship goes from one end to the other.
    for (const [along, delay] of [
      [-0.5, 0.45],
      [0.55, 0.85],
      [0, 1.3],
    ]) {
      const bx = x + Math.cos(heading) * size * along;
      const by = y + Math.sin(heading) * size * along;
      k.blast({
        kind: BlastKind.Burst,
        x: bx,
        y: by,
        size: size * 0.6,
        life: 0.9,
        delay,
      });
      sparks(k, bx, by, 16, size, delay);
    }
  }
  // Air coming up from the hull.
  for (let i = count(k, 10 + size); i > 0; i--) {
    k.particle({
      x: x + between(k, -0.7, 0.7) * size,
      y: y + between(k, -0.4, 0.4) * size,
      delay: between(k, 1.4, 3.4),
      life: between(k, 0.4, 0.9),
      size: 0.6,
      ramp: Ramp.Foam,
    });
  }
}

/** A building blown apart. */
export function buildingFalls(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 6, life: 1 });
  k.flash(x, y, 18, 0.9);
  sparks(k, x, y, 20, 8);
  smoke(k, x, y, 12, 2, 3, 0.2);
  for (let i = count(k, 14); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x,
      y,
      vx: Math.cos(a) * between(k, 3, 8),
      vy: Math.sin(a) * between(k, 2, 6),
      drag: 1.8,
      life: between(k, 0.7, 1.5),
      size: between(k, 1, 2),
      ramp: Ramp.Dust,
    });
  }
}

/** A shell that lands: on a ship, in the water round it. */
export function shellHit(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 2.4, life: 0.5 });
  k.blast({ kind: BlastKind.Splash, x, y, size: 2.6, life: 0.8 });
  sparks(k, x, y, 6, 3.4);
}

// ------------------------------------------------------------- departures

/** Smoke rolling away along the ground, all round. */
function smokeRing(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
  ramp: Ramp = Ramp.Smoke,
): void {
  const all = count(k, n, 6);
  for (let i = 0; i < all; i++) {
    const a = (i / all) * TAU + k.random() * 0.3;
    const v = reach * between(k, 1.5, 2.1);
    k.particle({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.5,
      vz: 0.5,
      drag: 1.9,
      delay: k.random() * 0.1,
      life: between(k, 0.9, 1.7),
      size: between(k, 1, 2.2),
      ramp,
    });
  }
}

/** A missile leaves its silo: a flash, a ring of smoke, a column of fire. */
export function siloLaunch(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 5, life: 0.8 });
  k.flash(x, y, 26, 1.4);
  smokeRing(k, x, y, 40, 6);
  sparks(k, x, y, 26, 7);
  for (let i = count(k, 34, 6); i > 0; i--) {
    k.particle({
      x: x + between(k, -0.8, 0.8),
      y,
      vx: between(k, -0.6, 0.6),
      vz: between(k, 5, 16),
      drag: 1.1,
      delay: k.random() * 0.7,
      life: between(k, 0.5, 1.3),
      size: between(k, 1, 2.4),
      ramp: k.random() < 0.6 ? Ramp.Fire : Ramp.Smoke,
    });
  }
}

/** An interceptor leaves its launcher: quick and dry. */
export function samLaunch(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 2.6, life: 0.45 });
  k.flash(x, y, 12, 0.5);
  smokeRing(k, x, y, 14, 3.2);
  sparks(k, x, y, 8, 4);
}

/** A missile breaks the surface over its submarine. */
export function seaLaunch(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Splash, x, y, size: 6, life: 1.4 });
  k.blast({
    kind: BlastKind.Burst,
    x,
    y,
    size: 2.6,
    life: 0.6,
    delay: 0.1,
  });
  k.flash(x, y, 16, 0.9);
  smokeRing(k, x, y, 22, 4.5, Ramp.Foam);
  smoke(k, x, y, 14, 1.8, 2.2, 0.1);
  sparks(k, x, y, 10, 5, 0.1);
}

/** A gun fires, toward `heading`. */
export function muzzle(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
): void {
  k.flash(x, y, 9, 0.25);
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  for (let i = count(k, 9, 3); i > 0; i--) {
    const v = between(k, 4, 15);
    k.particle({
      x: x + cx,
      y: y + cy,
      vx: cx * v + between(k, -2, 2),
      vy: cy * v + between(k, -2, 2),
      drag: 3,
      life: between(k, 0.12, 0.4),
      size: 1,
      ramp: i % 3 === 0 ? Ramp.Smoke : Ramp.Fire,
    });
  }
}

/** A ship new from the yard, in its country's colour. */
export function shipLaunched(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  color: Rgb,
): void {
  k.blast({ kind: BlastKind.Splash, x, y, size: size * 0.9, life: 1.3 });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: size * 1.5,
    life: 0.9,
    delay: 0.1,
    color,
  });
  smokeRing(k, x, y, 6 + size * 2, size * 0.7, Ramp.Foam);
}

/** Boats put off from the shore, or come alongside. */
export function foamBurst(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
): void {
  k.blast({ kind: BlastKind.Splash, x, y, size, life: 0.9 });
  smokeRing(k, x, y, 8, size * 0.8, Ramp.Foam);
}

/** Dust off a runway, thrown back from a plane going `heading`. */
export function runwayDust(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  steam = false,
): void {
  for (let i = count(k, 16, 4); i > 0; i--) {
    const v = between(k, 1, 9);
    k.particle({
      x: x - Math.cos(heading) * k.random() * 2,
      y: y - Math.sin(heading) * k.random() * 2,
      vx: -Math.cos(heading) * v + between(k, -1.2, 1.2),
      vy: -Math.sin(heading) * v + between(k, -1.2, 1.2),
      vz: between(k, 0, 1.4),
      drag: 2.2,
      delay: k.random() * 0.25,
      life: between(k, 0.4, 1.1),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: steam ? Ramp.Foam : Ramp.Dust,
    });
  }
}

// --------------------------------------------------------------- arrivals

/** Troops set foot on a beach: spray, sand, covering fire inland. */
export function beachLanding(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  color: Rgb,
): void {
  k.blast({ kind: BlastKind.Splash, x, y, size: 5, life: 1.2 });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: 9,
    life: 1,
    delay: 0.1,
    color,
  });
  smokeRing(k, x, y, 18, 4, Ramp.Foam);
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  for (let i = count(k, 34, 8); i > 0; i--) {
    const side = between(k, -4, 4);
    k.particle({
      x: x - cy * side + cx * 1.5,
      y: y + cx * side + cy * 1.5,
      vx: cx * between(k, 2, 7),
      vy: cy * between(k, 2, 7),
      vz: between(k, 1, 4),
      gravity: 6,
      drag: 1.2,
      delay: k.random() * 0.7,
      life: between(k, 0.5, 1.3),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: Ramp.Dust,
    });
  }
  for (let i = count(k, 16, 4); i > 0; i--) {
    const side = between(k, -4, 4);
    k.particle({
      x: x - cy * side,
      y: y + cx * side,
      vx: cx * 26,
      vy: cy * 26,
      delay: 0.15 + k.random() * 1.6,
      life: 0.22,
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
}

/** Troops dropped from a plane, under canopies of their country's colour. */
export function paradrop(k: Kitchen, x: number, y: number, color: Rgb): void {
  for (let i = Math.max(5, count(k, 18)); i > 0; i--) {
    const px = x + between(k, -7, 7);
    const py = y + between(k, -4, 4);
    const fall = between(k, 1.7, 2.6);
    const high = between(k, 8, 14);
    const at = { x: px, y: py, vx: between(k, -0.8, 0.8), life: fall };
    const delay = k.random() * 0.9;
    // The canopy, an arc of three, and the man under it.
    for (const [side, up, ramp] of [
      [-1, 1, Ramp.Country],
      [0, 2, Ramp.Country],
      [1, 1, Ramp.Country],
      [0, 0, Ramp.Smoke],
    ]) {
      k.particle({
        ...at,
        x: px + side,
        z: high + up,
        vz: -high / fall,
        delay,
        size: 1,
        ramp,
        color,
      });
    }
    k.particle({
      x: px,
      y: py,
      vz: 1,
      delay: delay + fall,
      life: 0.5,
      size: 1.5,
      ramp: Ramp.Dust,
    });
  }
}

/** A stick of bombs comes down from a bomber along its way. */
export function bombStick(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
): void {
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  for (let i = -3; i <= 3; i++) {
    const bx = x + cx * i * 2.6 + between(k, -0.6, 0.6);
    const by = y + cy * i * 2.6 + between(k, -0.6, 0.6);
    const delay = (i + 3) * 0.09;
    k.particle({
      x: bx,
      y: by,
      z: 9,
      vz: -9 / 0.35,
      delay,
      life: 0.35,
      size: 1,
      ramp: Ramp.Dust,
    });
    k.blast({
      kind: BlastKind.Burst,
      x: bx,
      y: by,
      size: between(k, 2.2, 3.4),
      life: 0.8,
      delay: delay + 0.35,
    });
    sparks(k, bx, by, 5, 4, delay + 0.35);
  }
}

/** Something finished, taken or improved. */
export function shine(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  color: Rgb,
  gold = 14,
): void {
  k.blast({ kind: BlastKind.Nova, x, y, size, life: 0.75, color });
  for (let i = count(k, gold, 3); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x: x + Math.cos(a) * size * 0.45,
      y: y + Math.sin(a) * size * 0.45,
      vx: Math.cos(a) * 1.4,
      vz: between(k, 2.4, 5.5),
      drag: 1.4,
      delay: k.random() * 0.25,
      life: between(k, 0.6, 1.2),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: Ramp.Gold,
    });
  }
}

/** Gold that comes in: coins out of the port. */
export function coins(k: Kitchen, x: number, y: number, gold: number): void {
  const n = Math.min(30, 6 + Math.log10(Math.max(10, gold)) * 4);
  for (let i = count(k, n, 3); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x,
      y,
      vx: Math.cos(a) * between(k, 1, 4.5),
      vy: Math.sin(a) * between(k, 0.5, 2),
      vz: between(k, 7, 14),
      gravity: 19,
      delay: k.random() * 0.4,
      life: between(k, 0.9, 1.5),
      size: k.random() < 0.75 ? 1 : 0.5,
      ramp: Ramp.Gold,
    });
  }
}

/** A country is gone: its colours burst out of where it stood. */
export function countryFalls(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  color: Rgb,
): void {
  const waves: readonly [number, number, Rgb][] = [
    [1.6, 0, color],
    [1.15, 0.22, [1, 0.92, 0.72]],
    [0.8, 0.45, color],
  ];
  for (const [wide, delay, tint] of waves) {
    k.blast({
      kind: BlastKind.Nova,
      x,
      y,
      size: size * wide,
      life: 1.7,
      delay,
      color: tint,
    });
  }
  k.flash(x, y, size * 2, 1.4);
  // The land breaks into pieces of its colour, thrown far, tumbling.
  for (let i = count(k, 170, 20); i > 0; i--) {
    const a = k.random() * TAU;
    const r = size * Math.sqrt(k.random()) * 0.6;
    const v = size * between(k, 0.35, 1.5);
    const piece: Particle = {
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.8,
      vz: size * between(k, 0.5, 1.6),
      gravity: size * 1.5,
      drag: 0.7,
      delay: k.random() * 0.2,
      life: between(k, 1.2, 2.4),
      size: k.random() < 0.3 ? 2 : 1,
      ramp: i % 4 === 0 ? Ramp.Gold : Ramp.Country,
      color,
    };
    k.particle({
      ...piece,
      delay: piece.delay! + 0.05,
      size: 0.5,
      life: piece.life * 0.8,
    });
    k.particle(piece);
  }
}

/** One rocket of the victory's fireworks. */
export function firework(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
  color: Rgb,
): void {
  const climb = 0.6;
  const top = size * between(k, 1.2, 2.2);
  for (let i = 0; i < 9; i++) {
    k.particle({
      x: x + (i % 3 === 2 ? between(k, -0.6, 0.6) : 0),
      y,
      vz: top / climb,
      delay: i * 0.03,
      life: climb,
      size: i < 2 ? 1 : 0.5,
      ramp: i < 3 ? Ramp.Tracer : Ramp.Spark,
    });
  }
  // Two crowns of stars, each star with its tail; now and then all gold.
  const gold = k.random() < 0.3;
  const n = count(k, 64, 18);
  const tail = k.density > 0.5 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const inner = i % 3 === 0;
    const a = (i / n) * TAU + k.random() * 0.15;
    const v = size * (inner ? 0.8 : 1.7) * between(k, 0.92, 1.08);
    const star: Particle = {
      x,
      y,
      vx: Math.cos(a) * v,
      vz: Math.sin(a) * v,
      z: top,
      gravity: size * 0.5,
      drag: 1.6,
      delay: climb,
      life: between(k, 1.1, 2.1),
      size: inner ? 0.5 : 1,
      ramp: gold || inner ? Ramp.Gold : Ramp.Country,
      color,
    };
    for (let t = tail - 1; t > 0; t--) {
      k.particle({
        ...star,
        delay: climb + t * 0.07,
        life: star.life * 0.8,
        size: 0.5,
      });
    }
    k.particle(star);
  }
  k.blast({
    kind: BlastKind.Nova,
    x,
    y: y - top,
    size: size * 0.7,
    life: 0.5,
    delay: climb,
    color: [1, 0.95, 0.8],
  });
  k.flash(x, y - top, size * 3, 0.9);
}
