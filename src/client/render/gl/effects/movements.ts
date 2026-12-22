/**
 * What moves leaves something behind: foam, smoke, fire, dust. Everything
 * that ships, planes and missiles do, from the moment they set off to the
 * moment they arrive or are lost. Same kitchen as recipes.ts; sizes are those
 * the units are drawn at (UnitLooks.ts), so that foam leaves from the stern
 * and fire from the tail.
 */

import { BlastKind } from "../passes/BlastPass";
import { type Particle, Ramp } from "../passes/ParticlePass";
import type { Drawn } from "../units/UnitLooks";
import { fallen, type Wreck } from "../units/Wrecks";
import {
  between,
  count,
  type Kitchen,
  type Rgb,
  shotDown,
  smoke,
  sparks,
  TAU,
} from "./recipes";

/** A tick's worth of road: where it starts, how far it goes, and the way the
 *  unit points. */
export interface Way {
  x: number;
  y: number;
  dx: number;
  dy: number;
  heading: number;
}

/** Colour of a Column that is smoke, not water. */
const OVER_LAND: Rgb = [1, 1, 0];
/** The least a plane that carries a crew measures, tiles. */
const CREWED = 7;

/** Seconds a tick lasts, more or less: what trails is spread over it. */
const TICK = 0.1;

/** A point of a hull: `along` toward the bow, `across` to starboard, tiles. */
export function on(
  x: number,
  y: number,
  heading: number,
  along: number,
  across: number,
): { x: number; y: number } {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  return { x: x + c * along - s * across, y: y + s * along + c * across };
}

/** Smoke or foam rolling away along the ground, all round. */
export function rollOut(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  reach: number,
  ramp: Ramp = Ramp.Smoke,
  delay = 0,
): void {
  const all = count(k, n, 6);
  for (let i = 0; i < all; i++) {
    const a = (i / all) * TAU + k.random() * 0.3;
    const v = reach * between(k, 1.5, 2.1);
    k.particle({
      x,
      y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v * 0.6,
      vz: 0.5,
      drag: 1.9,
      delay: delay + k.random() * 0.1,
      life: between(k, 0.9, 1.7),
      size: between(k, 1, 2.2),
      ramp,
    });
  }
}

// ------------------------------------------------------------------- ships

/**
 * A ship under way throws spray from its bow (`rich`: less for the small
 * ones). Its wake is WakePass's.
 */
export function bowSpray(
  k: Kitchen,
  way: Way,
  length: number,
  width: number,
  rich: number,
): void {
  const open = 1.4 + width * 0.5;
  for (const side of [-1, 1]) {
    if (k.random() > k.density * rich) continue;
    const t = k.random();
    const at = on(
      way.x + way.dx * t,
      way.y + way.dy * t,
      way.heading,
      length * between(k, 0.36, 0.46),
      side * width * 0.22,
    );
    k.particle({
      ...at,
      vx: -Math.sin(way.heading) * side * open,
      vy: Math.cos(way.heading) * side * open,
      vz: between(k, 0.6, 1.8),
      gravity: 5,
      drag: 0.9,
      delay: t * TICK,
      life: between(k, 0.3, 0.7),
      size: width > 3.4 && k.random() < 0.5 ? 1 : 0.5,
      ramp: Ramp.Foam,
    });
  }
}

/** Fire and smoke from a ship in trouble: `bad` 0 (hurt) to 1 (lost). The
 *  fires stay at the same places of its deck. */
export function shipBurns(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  length: number,
  width: number,
  bad: number,
  seed: number,
): void {
  const fires = 1 + Math.floor(bad * (length > 14 ? 3.4 : 2.2));
  for (let f = 0; f < fires; f++) {
    // Same places for the same ship, spread over the deck.
    const along = (((seed * 0.37 + f * 0.618) % 1) - 0.5) * 0.62 * length;
    const across = (((seed * 0.71 + f * 0.31) % 1) - 0.5) * 0.4 * width;
    const at = on(x, y, heading, along, across);
    if (k.random() < (0.3 + 0.6 * bad) * k.density) {
      k.particle({
        x: at.x + between(k, -0.3, 0.3),
        y: at.y + between(k, -0.2, 0.2),
        vx: between(k, 0.6, 1.8),
        vz: between(k, 2, 4.5),
        drag: 0.35,
        life: between(k, 1.4, 2.8),
        size: between(k, 0.9, 1.6 + length * 0.04),
        ramp: Ramp.Smoke,
      });
    }
    if (k.random() < bad * 1.3 * k.density) {
      k.particle({
        x: at.x + between(k, -0.5, 0.5),
        y: at.y + between(k, -0.3, 0.3),
        vz: between(k, 1.5, 4),
        vx: between(k, 0.2, 0.9),
        drag: 0.8,
        life: between(k, 0.35, 0.9),
        size: k.random() < 0.4 ? 1.5 : 1,
        ramp: Ramp.Fire,
      });
    }
    if (bad > 0.7 && k.random() < 0.05 * k.density) {
      sparks(k, at.x, at.y, 5, 3.5);
    }
  }
}

/**
 * A ship hit for the last time. Its own picture breaks in two and goes under
 * (Wrecks.ts), `seconds` long; here is what surrounds it: the blow, fires that
 * run along the deck, air coming up, and the whirl where it was.
 */
export function shipSinks(
  k: Kitchen,
  x: number,
  y: number,
  drawn: Drawn,
  heading: number,
  seconds: number,
): void {
  const { length, width } = drawn;
  const half = length / 2;
  k.blast({ kind: BlastKind.Burst, x, y, size: half * 0.8, life: 1.1 });
  k.blast({
    kind: BlastKind.Splash,
    x,
    y: y + width * 0.4,
    size: half * 0.95,
    life: 1.6,
    delay: 0.08,
  });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: half * 1.7,
    life: 1.1,
    angle: 1,
    color: [1, 0.86, 0.6],
  });
  k.flash(x, y, length * 2.2, 1.2);
  sparks(k, x, y, 12 + length * 1.6, half * 1.3);
  if (length > 9) {
    // A warship: its shells go up, the sea with them, and its oil burns.
    k.blast({
      kind: BlastKind.Column,
      x,
      y,
      size: length * 0.62,
      life: 3.6,
      delay: 0.12,
      angle: 0.9,
    });
    steelRain(k, x, y, 9, length * 0.8, 0.12);
    rollOut(k, x, y, 26, length * 0.7, Ramp.Foam, 0.12);
    k.blast({
      kind: BlastKind.Slick,
      x,
      y,
      size: length * 0.85,
      life: seconds * 1.7,
      delay: 0.5,
      angle: heading,
    });
  }

  // What it carried goes up, from one end to the other.
  const blows = length > 16 ? 5 : length > 9 ? 2 : length > 6 ? 1 : 0;
  for (let i = 0; i < blows; i++) {
    const along = (i % 2 === 0 ? 1 : -1) * between(k, 0.14, 0.38) * length;
    const at = on(x, y, heading, along, between(k, -0.2, 0.2) * width);
    const delay = (0.1 + ((i + k.random() * 0.6) / blows) * 0.42) * seconds;
    k.blast({
      kind: BlastKind.Burst,
      ...at,
      size: half * between(k, 0.3, 0.5),
      life: 0.9,
      delay,
    });
    k.flash(at.x, at.y, length, 0.6, delay);
    sparks(k, at.x, at.y, 10, half * 0.9, delay);
  }

  // Both halves burn as long as they float, and their smoke stays longer.
  for (let i = count(k, seconds * (3 + length * 0.7), 6); i > 0; i--) {
    const t = k.random() * 0.62;
    const side = i % 2 === 0 ? 1 : -1;
    const at = on(
      x,
      y,
      heading,
      side * (0.12 + 0.2 * k.random() + t * 0.15) * length,
      between(k, -0.35, 0.35) * width,
    );
    const hot = k.random() < 0.5;
    k.particle({
      ...at,
      vx: between(k, 0.4, 1.6),
      vz: between(k, 2, 5),
      drag: 0.4,
      delay: t * seconds,
      life: hot ? between(k, 0.4, 1) : between(k, 1.6, 3.2),
      size: between(k, 1, 1.4 + length * 0.05),
      ramp: hot ? Ramp.Fire : Ramp.Smoke,
    });
  }

  // Air coming up, thicker toward the end, then the sea closing.
  for (let i = count(k, seconds * (4 + length * 0.8), 6); i > 0; i--) {
    const t = Math.sqrt(k.random());
    const at = on(
      x,
      y,
      heading,
      between(k, -0.42, 0.42) * length * (1.1 - t * 0.5),
      between(k, -0.7, 0.7) * width,
    );
    k.particle({
      ...at,
      vz: 0.4,
      delay: (0.2 + t * 0.85) * seconds,
      life: between(k, 0.35, 0.9),
      size: k.random() < 0.25 ? 1 : 0.5,
      ramp: Ramp.Foam,
    });
  }
  k.blast({
    kind: BlastKind.Whirl,
    x,
    y,
    size: half * 0.9,
    life: 1.4 + seconds * 0.45,
    delay: seconds * 0.6,
  });
  // A few planks stay afloat.
  for (let i = count(k, 4 + length * 0.6, 3); i > 0; i--) {
    const a = k.random() * TAU;
    const r = half * between(k, 0.2, 0.9);
    k.particle({
      x: x + Math.cos(a) * r,
      y: y + Math.sin(a) * r * 0.8,
      vx: Math.cos(a) * 0.12,
      vy: Math.sin(a) * 0.12,
      delay: seconds * between(k, 0.4, 0.8),
      life: between(k, 4, 8),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: Ramp.Dust,
    });
  }
}

/** Red-hot plates that fly far, each at the end of its rope of smoke, and
 *  throw up water where they fall. */
export function steelRain(
  k: Kitchen,
  x: number,
  y: number,
  n: number,
  length: number,
  delay: number,
): void {
  const plates = count(k, n, 3);
  const links = k.density > 0.5 ? 15 : 8;
  for (let i = 0; i < plates; i++) {
    const a = ((i + k.random()) / plates) * TAU;
    const flight = between(k, 1.3, 2.7);
    const far = length * between(k, 0.55, 1.5);
    const vx = (Math.cos(a) * far) / flight;
    const vy = (Math.sin(a) * far * 0.8) / flight;
    const gravity = length * between(k, 0.8, 1.15);
    const vz = (gravity * flight) / 2;
    k.particle({
      x,
      y,
      vx,
      vy,
      vz,
      gravity,
      delay,
      life: flight,
      size: between(k, 1, 2),
      ramp: Ramp.Spark,
    });
    for (let n = 1; n < links; n++) {
      const t = (n / links) * flight;
      const hot = n % 3 !== 0;
      k.particle({
        x: x + vx * t,
        y: y + vy * t,
        z: vz * t - (gravity * t * t) / 2,
        vx: 0.5,
        delay: delay + t,
        life: hot ? between(k, 0.3, 0.6) : between(k, 0.9, 1.7),
        size: hot ? 1 : between(k, 1, 1.8),
        ramp: hot ? Ramp.Fire : Ramp.Smoke,
      });
    }
    k.blast({
      kind: BlastKind.Splash,
      x: x + vx * flight,
      y: y + vy * flight,
      size: between(k, 1.8, 3.4),
      life: 1.1,
      delay: delay + flight,
    });
  }
}

/** A ship new from the yard: it slides into the water under a ribbon of its
 *  country's colour. */
export function shipLaunched(
  k: Kitchen,
  x: number,
  y: number,
  { length }: Drawn,
  color: Rgb,
): void {
  const half = length / 2;
  k.blast({ kind: BlastKind.Splash, x, y, size: half * 0.9, life: 1.5 });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: half * 1.6,
    life: 1.1,
    delay: 0.1,
    color,
  });
  rollOut(k, x, y, 8 + length, half * 0.8, Ramp.Foam);
  // Confetti in its colours, thrown up from the deck.
  for (let i = count(k, 16 + length * 1.5, 6); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x: x + Math.cos(a) * half * 0.4,
      y: y + Math.sin(a) * half * 0.3,
      vx: Math.cos(a) * between(k, 1, 4),
      vy: Math.sin(a) * between(k, 0.5, 2),
      vz: between(k, 6, 12),
      gravity: 9,
      drag: 0.9,
      delay: 0.15 + k.random() * 0.4,
      life: between(k, 1.1, 2),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: i % 3 === 0 ? Ramp.Gold : Ramp.Country,
      color,
    });
  }
}

/** Water thrown about where something comes alongside. */
export function foamBurst(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
): void {
  k.blast({ kind: BlastKind.Splash, x, y, size, life: 0.9 });
  rollOut(k, x, y, 8, size * 0.8, Ramp.Foam);
}

/** Boats put off from the shore: sand and foam behind, colours ahead. */
export function putsOff(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  drawn: Drawn,
  color: Rgb,
): void {
  foamBurst(k, x, y, drawn.length * 0.55);
  for (let i = count(k, 20, 5); i > 0; i--) {
    const v = between(k, 1.5, 6);
    const a = heading + Math.PI + between(k, -0.9, 0.9);
    const at = on(x, y, heading, -drawn.length * 0.4, between(k, -2, 2));
    k.particle({
      ...at,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: between(k, 0.5, 2.5),
      gravity: 5,
      drag: 1.6,
      delay: k.random() * 0.3,
      life: between(k, 0.4, 1),
      size: k.random() < 0.4 ? 1 : 0.5,
      ramp: i % 3 === 0 ? Ramp.Dust : Ramp.Foam,
    });
  }
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: drawn.length * 0.75,
    life: 0.7,
    angle: 1,
    color,
  });
}

/** A submarine comes up: the water heaves, breaks, and runs off its deck. */
export function surfaces(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { length, width }: Drawn,
): void {
  for (const along of [0.34, -0.3]) {
    const at = on(x, y, heading, along * length, 0);
    k.blast({
      kind: BlastKind.Splash,
      ...at,
      size: length * 0.34,
      life: 1.3,
      delay: along > 0 ? 0 : 0.25,
    });
  }
  for (let i = count(k, 14 + length * 3, 8); i > 0; i--) {
    const side = i % 2 === 0 ? 1 : -1;
    const at = on(
      x,
      y,
      heading,
      between(k, -0.45, 0.45) * length,
      side * width * between(k, 0.1, 0.5),
    );
    const v = between(k, 0.8, 3);
    k.particle({
      ...at,
      vx: -Math.sin(heading) * side * v,
      vy: Math.cos(heading) * side * v,
      drag: 1,
      delay: k.random() * 0.7,
      life: between(k, 0.7, 1.7),
      size: k.random() < 0.4 ? 1 : 0.5,
      ramp: Ramp.Foam,
    });
  }
}

/** A submarine goes down: air blown from its flanks, then only bubbles. */
export function dives(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { length, width }: Drawn,
  seconds: number,
): void {
  for (let i = count(k, 20 + length * 4, 10); i > 0; i--) {
    const t = k.random();
    const at = on(
      x,
      y,
      heading,
      // It goes under from the bow back.
      (0.5 - t) * length + between(k, -0.6, 0.6),
      between(k, -0.5, 0.5) * width,
    );
    k.particle({
      ...at,
      vx: between(k, -0.4, 0.4),
      vy: between(k, -0.4, 0.4),
      delay: t * seconds + k.random() * 0.2,
      life: between(k, 0.5, 1.3),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: Ramp.Foam,
    });
  }
  k.blast({
    kind: BlastKind.Whirl,
    x,
    y,
    size: length * 0.36,
    life: 1.6,
    delay: seconds * 0.55,
  });
}

/** Boarded: it changes hands, and its new colours run over it. */
export function captured(
  k: Kitchen,
  x: number,
  y: number,
  { length }: Drawn,
  color: Rgb,
): void {
  for (const [wide, delay] of [
    [0.75, 0],
    [1.05, 0.18],
  ]) {
    k.blast({
      kind: BlastKind.Nova,
      x,
      y,
      size: length * wide + 2,
      life: 0.9,
      delay,
      color,
    });
  }
  // A flag's worth of colour goes up.
  for (let i = count(k, 26, 8); i > 0; i--) {
    k.particle({
      x: x + between(k, -0.35, 0.35) * length,
      y: y + between(k, -0.5, 0.5),
      vx: between(k, 0.4, 1.6),
      vz: between(k, 3, 8),
      drag: 1.2,
      delay: k.random() * 0.5,
      life: between(k, 0.8, 1.5),
      size: k.random() < 0.4 ? 1 : 0.5,
      ramp: i % 4 === 0 ? Ramp.Gold : Ramp.Country,
      color,
    });
  }
}

// -------------------------------------------------------------------- guns

/** A gun fires: a tongue of fire, sparks, and a puff that hangs there. */
export function muzzle(
  k: Kitchen,
  x: number,
  y: number,
  { heading, size }: { heading: number; size: number },
): void {
  k.flash(x, y, 9 * size, 0.3);
  if (size > 1) {
    // A ship's gun: its breath flattens the water round it.
    k.blast({ kind: BlastKind.Burst, x, y, size: 1.5 * size, life: 0.35 });
    rollOut(k, x, y, 7, 2 * size, Ramp.Foam);
  }
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  for (let i = count(k, 13 * size, 4); i > 0; i--) {
    const v = between(k, 3, 20) * size;
    const wide = 0.16 * v;
    k.particle({
      x: x + cx * k.random(),
      y: y + cy * k.random(),
      vx: cx * v + between(k, -wide, wide),
      vy: cy * v + between(k, -wide, wide),
      drag: 4,
      life: between(k, 0.12, 0.4),
      size: size > 1 && k.random() < 0.4 ? 1.5 : 1,
      ramp: i % 4 === 0 ? Ramp.Spark : Ramp.Fire,
    });
  }
  for (let i = count(k, 7 * size, 2); i > 0; i--) {
    k.particle({
      x: x + cx * between(k, 0.5, 2.2) * size,
      y: y + cy * between(k, 0.5, 2.2) * size,
      vx: cx * between(k, 1, 4) + 0.5,
      vy: cy * between(k, 1, 4),
      vz: between(k, 0.3, 1.2),
      drag: 2,
      delay: 0.06 + k.random() * 0.1,
      life: between(k, 0.6, 1.4),
      size: between(k, 0.9, 1.7) * Math.sqrt(size),
      ramp: Ramp.Smoke,
    });
  }
}

/** A shell in the air: red-hot, a thread of smoke behind it. */
export function shellTrail(k: Kitchen, way: Way): void {
  const n = count(k, 4, 1);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const at = {
      x: way.x + way.dx * t,
      y: way.y + way.dy * t,
      delay: t * TICK,
    };
    k.particle({ ...at, life: 0.16, size: 1, ramp: Ramp.Spark });
    if (i % 2 === 0) {
      k.particle({
        ...at,
        vx: 0.4,
        life: between(k, 0.4, 0.9),
        size: 0.5,
        ramp: Ramp.Smoke,
      });
    }
  }
}

/** A burst of tracers from one plane at another, and what it tears off. */
export function gunBurst(
  k: Kitchen,
  x: number,
  y: number,
  tx: number,
  ty: number,
): void {
  const far = Math.max(1, Math.hypot(tx - x, ty - y));
  const flight = far / 60;
  const cx = (tx - x) / far;
  const cy = (ty - y) / far;
  for (let i = count(k, 5, 2); i > 0; i--) {
    const off = between(k, -0.5, 0.5);
    k.particle({
      x: x - cy * off + cx,
      y: y + cx * off + cy,
      vx: cx * 60 + between(k, -2.5, 2.5),
      vy: cy * 60 + between(k, -2.5, 2.5),
      delay: k.random() * TICK,
      life: flight,
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
  if (k.random() < 0.35 * k.density) sparks(k, tx, ty, 4, 2.4, flight);
}

// ---------------------------------------------------------------- missiles

/**
 * A missile leaves its silo: the pit breathes fire, a bank of smoke rolls out
 * over the land, two ducts blow flames to the sides, and the column it climbs
 * on stays behind and leans with the wind. `size`: 1 for an atom bomb.
 */
export function siloLaunch(
  k: Kitchen,
  x: number,
  y: number,
  size: number,
): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 5.5 * size, life: 0.9 });
  k.blast({
    kind: BlastKind.Column,
    x,
    y,
    size: 8.5 * size,
    life: 4 + size,
    pace: 1.15 - 0.25 * size,
    angle: 1,
    color: OVER_LAND,
  });
  for (let i = 0; i < Math.ceil(size); i++) {
    k.blast({
      kind: BlastKind.Nova,
      x,
      y,
      size: (15 + i * 7) * size,
      life: 1.1 + i * 0.3,
      delay: i * 0.2,
      angle: 1,
      color: [1, 0.9, 0.7],
    });
  }
  k.flash(x, y, 34 * size, 2.6);
  rollOut(k, x, y, 34 * size, 9 * size, Ramp.Dust, 0.15);
  sparks(k, x, y, 40 * size, 8 * size);
  sparks(k, x, y, 16 * size, 5 * size, 0.5);
  // Two flame ducts, right and left of the pit.
  for (let i = count(k, 56 * size, 8); i > 0; i--) {
    const side = i % 2 === 0 ? 1 : -1;
    const v = between(k, 6, 22) * size;
    k.particle({
      x: x + side,
      y: y + between(k, -0.4, 0.4),
      vx: side * v,
      vz: between(k, 0.5, 4),
      drag: 2.6,
      delay: k.random() * 1.2,
      life: between(k, 0.4, 1.1),
      size: between(k, 1, 2.4),
      ramp: i % 5 === 0 ? Ramp.Smoke : Ramp.Fire,
    });
  }
  // The column, then its smoke, which leans with the wind and stays.
  for (let i = count(k, 90 * size, 8); i > 0; i--) {
    const late = k.random();
    const hot = late < 0.4 && i % 3 !== 0;
    k.particle({
      x: x + between(k, -1, 1) * size,
      y: y + between(k, -0.4, 0.4),
      vx: hot ? between(k, -0.4, 0.8) : between(k, 0.6, 2.2),
      vz: between(k, 5, 19) * (hot ? 1 : 0.7),
      drag: 0.8,
      delay: late * 2.4,
      life: hot ? between(k, 0.4, 1) : between(k, 2.4, 5),
      size: between(k, 1, hot ? 2.4 : 3.2),
      ramp: hot ? Ramp.Fire : Ramp.Smoke,
    });
  }
}

/** The fire behind a missile and, for a bomb, the road of smoke it leaves
 *  across the sky. `tail`: from its middle to its engine, tiles. */
export function rocketTrail(
  k: Kitchen,
  way: Way,
  tail: number,
  size: number,
  smoky: boolean,
): void {
  const step = Math.hypot(way.dx, way.dy);
  if (step === 0) return;
  const cx = way.dx / step;
  const cy = way.dy / step;
  const fire = count(k, 3 + 4 * size);
  for (let i = 0; i < fire; i++) {
    const t = (i + k.random()) / fire;
    const back = between(k, 2, 9) * size;
    k.particle({
      x: way.x + way.dx * t - cx * tail,
      y: way.y + way.dy * t - cy * tail,
      vx: -cx * back + between(k, -1, 1) * size,
      vy: -cy * back + between(k, -1, 1) * size,
      drag: 2,
      delay: t * TICK,
      life: between(k, 0.18, 0.55) * (0.7 + 0.4 * size),
      size: between(k, 0.7, 1 + size * 0.9),
      ramp: i % 6 === 5 ? Ramp.Spark : Ramp.Fire,
    });
  }
  if (!smoky) return;
  const puffs = count(k, 1 + step * 0.45 * size, 1);
  for (let i = 0; i < puffs; i++) {
    const t = (i + k.random()) / puffs;
    k.particle({
      x: way.x + way.dx * t - cx * (tail + 1.5 * size),
      y: way.y + way.dy * t - cy * (tail + 1.5 * size),
      vx: between(k, 0.1, 0.8),
      vy: between(k, -0.3, 0.3),
      delay: 0.12 + t * TICK,
      life: between(k, 1.6, 3.6) * (0.6 + 0.4 * size),
      size: between(k, 0.8, 1.2 + size * 0.8),
      ramp: Ramp.Smoke,
    });
  }
}

/** Water lifted on both sides of a missile that skims the waves. */
export function spray(k: Kitchen, way: Way, width: number): void {
  const cx = Math.cos(way.heading);
  const cy = Math.sin(way.heading);
  for (const side of [-1, 1]) {
    for (let i = count(k, 2); i > 0; i--) {
      const t = k.random();
      k.particle({
        x: way.x + way.dx * t - cy * side * width * 0.3,
        y: way.y + way.dy * t + cx * side * width * 0.3,
        vx: -cy * side * between(k, 2, 5) - cx * 2,
        vy: cx * side * between(k, 2, 5) - cy * 2,
        drag: 2.2,
        delay: t * TICK,
        life: between(k, 0.4, 0.9),
        size: 0.5,
        ramp: Ramp.Foam,
      });
    }
  }
}

/** An interceptor leaves its launcher: quick and dry, thrown back behind. */
export function samLaunch(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Burst, x, y, size: 3.2, life: 0.5 });
  k.flash(x, y, 14, 0.6);
  rollOut(k, x, y, 20, 4.2);
  sparks(k, x, y, 12, 5);
}

/** A thin white thread, bright at its head. */
export function interceptorTrail(k: Kitchen, way: Way, length: number): void {
  const step = Math.hypot(way.dx, way.dy);
  if (step === 0) return;
  const cx = way.dx / step;
  const cy = way.dy / step;
  const n = count(k, 2 + step * 0.9, 1);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const at = {
      x: way.x + way.dx * t - cx * length * 0.45,
      y: way.y + way.dy * t - cy * length * 0.45,
      delay: t * TICK,
    };
    k.particle({
      ...at,
      vx: between(k, 0, 0.5),
      life: between(k, 0.9, 1.7),
      size: between(k, 0.6, 1.1),
      ramp: Ramp.Smoke,
    });
    if (i % 2 === 0) {
      k.particle({ ...at, life: 0.22, size: 1, ramp: Ramp.Spark });
    }
  }
}

/** A missile breaks the surface over its submarine: the sea swells, bursts,
 *  and falls back white. */
export function seaLaunch(k: Kitchen, x: number, y: number): void {
  k.blast({ kind: BlastKind.Splash, x, y, size: 8, life: 1.7 });
  k.blast({
    kind: BlastKind.Burst,
    x,
    y,
    size: 3.4,
    life: 0.7,
    delay: 0.12,
  });
  k.flash(x, y, 18, 1);
  rollOut(k, x, y, 30, 6, Ramp.Foam);
  smoke(k, x, y, 22, 2.2, 2.6, 0.1);
  sparks(k, x, y, 14, 6, 0.1);
  // A column of water, falling back as rain.
  for (let i = count(k, 40, 8); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x: x + between(k, -1, 1),
      y: y + between(k, -0.5, 0.5),
      vx: Math.cos(a) * between(k, 0.5, 4),
      vy: Math.sin(a) * between(k, 0.3, 2),
      vz: between(k, 6, 17),
      gravity: 15,
      life: between(k, 1, 2),
      size: k.random() < 0.3 ? 1 : 0.5,
      ramp: Ramp.Foam,
    });
  }
}

// ------------------------------------------------------------------ planes

/** Two white lines off the wing tips of a plane. */
export function contrail(
  k: Kitchen,
  way: Way,
  length: number,
  width: number,
): void {
  const step = Math.hypot(way.dx, way.dy);
  // No gap in the lines, however fast it goes.
  const n = Math.min(6, Math.max(1, Math.round(step / 0.6)));
  for (const side of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      if (k.random() > k.density) continue;
      const t = (i + 0.5) / n;
      const at = on(
        way.x + way.dx * t,
        way.y + way.dy * t,
        way.heading,
        -length * 0.28,
        side * width * 0.42,
      );
      k.particle({
        ...at,
        delay: t * TICK,
        life: between(k, 0.7, 1) * (0.6 + width * 0.09),
        size: 0.5,
        ramp: Ramp.Foam,
      });
    }
  }
}

/** Dust thrown back along the runway by a plane that leaves the ground. */
export function takeOff(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { length }: Drawn,
): void {
  for (let i = count(k, 18 + length * 2, 5); i > 0; i--) {
    const t = k.random();
    const at = on(x, y, heading, -t * length * 1.2, between(k, -0.8, 0.8));
    const v = between(k, 1, 9);
    k.particle({
      ...at,
      vx: -Math.cos(heading) * v + between(k, -1.4, 1.4),
      vy: -Math.sin(heading) * v + between(k, -1.4, 1.4),
      vz: between(k, 0, 1.6),
      drag: 2.2,
      delay: k.random() * 0.45,
      life: between(k, 0.5, 1.4),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: Ramp.Dust,
    });
  }
}

/** Two puffs where the wheels touch. */
export function touchDown(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { width }: Drawn,
): void {
  for (const side of [-1, 1]) {
    const at = on(x, y, heading, 0, side * width * 0.15);
    for (let i = count(k, 7, 2); i > 0; i--) {
      const v = between(k, 1, 5);
      k.particle({
        ...at,
        vx: -Math.cos(heading) * v + between(k, -0.8, 0.8),
        vy: -Math.sin(heading) * v + between(k, -0.8, 0.8),
        vz: between(k, 0.2, 1.2),
        drag: 2.4,
        delay: k.random() * 0.12,
        life: between(k, 0.4, 0.9),
        size: k.random() < 0.4 ? 1 : 0.5,
        ramp: Ramp.Smoke,
      });
    }
  }
}

/** Shot off a carrier's deck: a line of steam along the rail, a spark where
 *  the wheels leave it. `deck`: the carrier's length. */
export function catapult(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  deck: number,
): void {
  const n = count(k, 26, 6);
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const at = on(x, y, heading, (t - 0.35) * deck, between(k, -0.4, 0.4));
    k.particle({
      ...at,
      vx: between(k, 0.2, 1.4),
      vy: between(k, -0.6, 0.6),
      vz: between(k, 0.4, 1.6),
      drag: 1.2,
      delay: t * 0.28,
      life: between(k, 0.6, 1.5),
      size: k.random() < 0.4 ? 1.5 : 1,
      ramp: Ramp.Foam,
    });
  }
  const end = on(x, y, heading, deck * 0.55, 0);
  sparks(k, end.x, end.y, 8, 3.5, 0.26);
  k.flash(end.x, end.y, 8, 0.4, 0.26);
}

/**
 * A plane that goes down: hit in the air, then its own picture spins to the
 * ground (Wrecks.ts) at the end of a rope of smoke, and it blows up there.
 */
export function planeFalls(
  k: Kitchen,
  fall: Wreck,
  { length }: Drawn,
  overLand: boolean,
  color: Rgb,
): void {
  shotDown(k, fall.x, fall.y, length * 0.42);
  // Those who got out of it.
  const crew = length > CREWED ? 3 : 1;
  for (let i = 0; i < crew; i++) {
    const at = fallen(fall, 0.12 + i * 0.12);
    k.blast({
      kind: BlastKind.Canopy,
      x: at.x + between(k, -2.5, 2.5),
      y: at.y + between(k, -2.5, 2.5),
      size: between(k, 1.2, 1.5),
      life: between(k, 5, 6.5),
      delay: 0.35 + i * 0.4,
      color,
      // From afar, one man; from farther, none.
      angle: 2 + i * 1.2,
    });
  }
  ropeOfSmoke(k, fall, 24 + length * 4);
  // Bits of it, that flutter down more slowly.
  for (let i = count(k, 10, 3); i > 0; i--) {
    const a = k.random() * TAU;
    k.particle({
      x: fall.x,
      y: fall.y,
      vx: Math.cos(a) * between(k, 2, 8),
      vy: Math.sin(a) * between(k, 2, 7),
      z: 5,
      vz: -between(k, 1, 3),
      drag: 1.1,
      life: between(k, 1.2, 2.4),
      size: k.random() < 0.4 ? 1 : 0.5,
      ramp: i % 2 === 0 ? Ramp.Fire : Ramp.Country,
      color: [0.7, 0.72, 0.76],
    });
  }
  const { seconds } = fall;
  const end = fallen(fall, 1);
  const size = length * 0.45 + 1;
  k.blast({
    kind: BlastKind.Burst,
    ...end,
    size,
    life: 1,
    delay: seconds,
  });
  k.flash(end.x, end.y, length * 2, 0.7, seconds);
  sparks(k, end.x, end.y, 16, size * 1.4, seconds);
  if (overLand) {
    // The wreck burns on.
    smoke(k, end.x, end.y, 30, size * 0.4, 6, seconds + 0.2);
    for (let i = count(k, 26, 5); i > 0; i--) {
      k.particle({
        x: end.x + between(k, -0.35, 0.35) * size,
        y: end.y + between(k, -0.25, 0.25) * size,
        vx: between(k, 0.2, 0.9),
        vz: between(k, 1.5, 4),
        drag: 0.7,
        delay: seconds + 0.3 + k.random() * 4,
        life: between(k, 0.4, 0.9),
        size: between(k, 0.8, 1.7),
        ramp: Ramp.Fire,
      });
    }
    rollOut(k, end.x, end.y, 18, size * 1.2, Ramp.Dust, seconds);
  } else {
    k.blast({
      kind: BlastKind.Splash,
      ...end,
      size: size * 1.2,
      life: 1.5,
      delay: seconds + 0.05,
    });
    rollOut(k, end.x, end.y, 14, size, Ramp.Foam, seconds);
  }
}

/** A plane thrown off a deck that blows up: smoking all the way to the sea. */
export function planeThrown(k: Kitchen, fall: Wreck, { length }: Drawn): void {
  ropeOfSmoke(k, fall, 26);
  const delay = (fall.delay ?? 0) + fall.seconds;
  const end = fallen(fall, 1);
  k.blast({
    kind: BlastKind.Splash,
    ...end,
    size: length * 0.8,
    life: 1.4,
    delay,
  });
  k.blast({
    kind: BlastKind.Burst,
    ...end,
    size: length * 0.35,
    life: 0.7,
    delay,
  });
}

/** What a falling plane leaves behind it, from where it was hit. */
function ropeOfSmoke(k: Kitchen, fall: Wreck, amount: number): void {
  const n = count(k, amount, 8);
  for (let i = 0; i < n; i++) {
    const t = (i + k.random()) / n;
    const at = fallen(fall, t);
    const hot = i % 5 < 2;
    k.particle({
      x: at.x + between(k, -0.4, 0.4),
      y: at.y + between(k, -0.4, 0.4),
      vx: between(k, 0.1, 0.9),
      vz: between(k, 0.4, 1.6),
      delay: (fall.delay ?? 0) + t * fall.seconds,
      life: hot ? between(k, 0.3, 0.8) : between(k, 1.2, 2.6),
      size: between(k, 0.7, 1.7) * (1.2 - 0.4 * t),
      ramp: hot ? Ramp.Fire : Ramp.Smoke,
    });
  }
}

// ---------------------------------------------------------------- landings

/** Seconds a boat stays on the beach it reached. */
export const BEACHED = 6;

/**
 * Troops set foot on a beach: the boat runs aground (Ending.Stays) and drops
 * its ramp, their colours open over the shore, then they come out in waves and
 * run inland behind their own fire, between two walls of smoke.
 */
export function beachLanding(
  k: Kitchen,
  x: number,
  y: number,
  heading: number,
  { length }: Drawn,
  color: Rgb,
): void {
  const reach = length * 0.6;
  const cx = Math.cos(heading);
  const cy = Math.sin(heading);
  /** `side` along the shore, `far` inland. */
  const ashore = (side: number, far: number): Pick<Particle, "x" | "y"> => ({
    x: x - cy * side + cx * far,
    y: y + cx * side + cy * far,
  });
  k.blast({ kind: BlastKind.Splash, x, y, size: reach, life: 1.4 });
  k.blast({
    kind: BlastKind.Nova,
    ...ashore(0, length * 0.5),
    size: length * 1.5,
    life: 1.6,
    delay: 0.15,
    color,
    angle: 1,
  });
  rollOut(k, x, y, 24, reach, Ramp.Foam);
  // The men, wave after wave, each man a dot of his country's colour with
  // sand at his heels.
  for (let i = count(k, 54, 12); i > 0; i--) {
    const wave = i % 3;
    const side = between(k, -0.35, 0.35) * length;
    const fan = side * 0.5 + between(k, -0.6, 0.6);
    const speed = between(k, 2.6, 4.2);
    const man = {
      ...ashore(side * 0.4, length * 0.35),
      vx: cx * speed - cy * fan,
      vy: cy * speed + cx * fan,
      delay: 0.5 + wave * 0.9 + k.random() * 0.6,
      life: between(k, 1.8, 3),
    };
    k.particle({ ...man, size: 1, ramp: Ramp.Country, color });
    k.particle({
      ...man,
      delay: man.delay + 0.18,
      vz: between(k, 0.4, 1),
      size: 0.5,
      ramp: Ramp.Dust,
    });
  }
  // Fire ahead of them, and what it hits.
  for (let i = count(k, 54, 8); i > 0; i--) {
    k.particle({
      ...ashore(between(k, -0.7, 0.7) * length, between(k, 0.2, 0.9) * length),
      vx: cx * 30 + between(k, -5, 5),
      vy: cy * 30 + between(k, -5, 5),
      delay: 0.3 + k.random() * 3.6,
      life: between(k, 0.18, 0.36),
      size: 0.5,
      ramp: Ramp.Tracer,
    });
  }
  for (let i = 0; i < 6; i++) {
    const at = ashore(
      between(k, -1, 1) * length,
      between(k, 0.9, 2.1) * length,
    );
    const delay = 0.5 + i * 0.5 + k.random() * 0.25;
    k.blast({
      kind: BlastKind.Burst,
      ...at,
      size: between(k, 2, 3.4),
      life: 0.8,
      delay,
    });
    k.flash(at.x, at.y, 9, 0.4, delay);
    sparks(k, at.x, at.y, 7, 3.8, delay);
    rollOut(k, at.x, at.y, 6, 1.6, Ramp.Dust, delay);
  }
  // Two smoke screens on the wings.
  for (const side of [-1, 1]) {
    for (let n = 0; n < 3; n++) {
      const at = ashore(side * length * 0.95, length * (0.3 + n * 0.5));
      smoke(k, at.x, at.y, 11, 2.2, 5, 0.3 + n * 0.35);
    }
  }
}
