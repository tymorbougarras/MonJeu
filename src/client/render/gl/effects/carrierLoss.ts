/**
 * The end of an aircraft carrier, the greatest loss there is at sea. Its own
 * picture is thrown out of the water, snaps and goes under (Ending.Breaks,
 * unit.frag.glsl); here is all that surrounds it, act by act: fires that run
 * along the deck, the magazines going up in a tower of water and fire, its
 * planes and its steel raining far around, the two halves burning on their own
 * oil, and the sea that closes, then heaves one last time.
 */

import { BlastKind } from "../passes/BlastPass";
import { Ramp } from "../passes/ParticlePass";
import type { Drawn } from "../units/UnitLooks";
import { BLOWS_AT, SLAMS_AT } from "../units/Wrecks";
import { on, rollOut, steelRain } from "./movements";
import { between, count, type Kitchen, sparks, TAU } from "./recipes";

/** Planes thrown off its deck. */
const PLANES = 5;

/** One of its planes, thrown off: where to, and when. */
export interface Thrown {
  heading: number;
  way: number;
  seconds: number;
  delay: number;
}

/** `seconds` for the whole of it. Returns the planes it throws overboard. */
export function carrierBreaks(
  k: Kitchen,
  x: number,
  y: number,
  { length, width }: Drawn,
  heading: number,
  seconds: number,
): Thrown[] {
  const half = length / 2;
  const blows = BLOWS_AT * seconds;
  const slams = SLAMS_AT * seconds;
  const at = (along: number, across: number) =>
    on(x, y, heading, along * length, across * width);

  // 1. Its deck goes off from one end to the other, faster and faster.
  for (let i = 0; i < 9; i++) {
    const t = Math.sqrt(i / 9);
    const spot = at(
      (i % 2 === 0 ? 1 : -1) * (0.4 - t * 0.34),
      between(k, -0.25, 0.25),
    );
    const delay = t * blows * 0.94;
    k.blast({
      kind: BlastKind.Burst,
      ...spot,
      size: half * between(k, 0.2, 0.34),
      life: 0.7,
      delay,
    });
    k.flash(spot.x, spot.y, length * 0.8, 0.4, delay);
    sparks(k, spot.x, spot.y, 7, half * 0.7, delay);
  }

  // 2. The magazines: light first, then the sea thrown up on both sides.
  k.flash(x, y, length * 5, 2.4, blows);
  k.blast({
    kind: BlastKind.Burst,
    x,
    y,
    size: half * 1.7,
    life: 1.7,
    delay: blows,
  });
  k.blast({
    kind: BlastKind.Column,
    x,
    y: y - width * 0.1,
    size: length * 0.85,
    life: 5.4,
    pace: 0.85,
    delay: blows + 0.05,
    angle: 1,
  });
  for (const [wide, late] of [
    [2.6, 0],
    [3.7, 0.18],
  ]) {
    k.blast({
      kind: BlastKind.Nova,
      x,
      y,
      size: half * wide,
      life: 1.9,
      delay: blows + late,
      angle: 1,
      color: [1, 0.9, 0.72],
    });
  }
  sparks(k, x, y, 90, half * 1.6, blows);
  rollOut(k, x, y, 54, length * 0.9, Ramp.Foam, blows + 0.05);
  steelRain(k, x, y, 20, length, blows);

  // 3. It falls back and snaps: the hull slaps the sea along its length.
  for (const along of [-0.42, -0.14, 0.14, 0.42]) {
    const spot = at(along, 0.3);
    k.blast({
      kind: BlastKind.Splash,
      ...spot,
      size: half * between(k, 0.5, 0.68),
      life: 1.7,
      delay: slams + Math.abs(along) * 0.35,
    });
  }
  k.blast({
    kind: BlastKind.Burst,
    x,
    y,
    size: half * 0.95,
    life: 1.3,
    delay: slams,
  });
  k.flash(x, y, length * 2.6, 1.2, slams);
  sparks(k, x, y, 34, half * 1.1, slams);
  rollOut(k, x, y, 40, length * 0.8, Ramp.Foam, slams);
  k.blast({
    kind: BlastKind.Slick,
    x,
    y,
    size: length * 0.92,
    life: seconds * 1.6,
    delay: slams,
    angle: heading,
  });

  // 4. Two halves, each with its own fire, and shells still going off.
  const afloat = seconds * 0.9 - slams;
  for (let i = 0; i < 9; i++) {
    const t = (i + k.random() * 0.7) / 9;
    const side = i % 2 === 0 ? 1 : -1;
    const spot = at(
      side * (0.16 + t * 0.22 + k.random() * 0.12),
      between(k, -0.2, 0.2),
    );
    const delay = slams + 0.5 + t * afloat * 0.8;
    k.blast({
      kind: BlastKind.Burst,
      ...spot,
      size: half * between(k, 0.24, 0.52) * (1 - t * 0.35),
      life: 1,
      delay,
    });
    k.flash(spot.x, spot.y, length, 0.6, delay);
    sparks(k, spot.x, spot.y, 10, half * 0.8, delay);
  }
  // Their smoke: two leaning pillars, black at the foot.
  for (let i = count(k, 300, 24); i > 0; i--) {
    const t = k.random();
    const side = i % 2 === 0 ? 1 : -1;
    const hot = k.random() < 0.45 * (1 - t * 0.5);
    k.particle({
      ...at(
        side * (0.1 + t * 0.2 + between(k, -0.06, 0.1)),
        between(k, -0.3, 0.3),
      ),
      vx: hot ? between(k, 0, 1) : between(k, 1.2, 3.6),
      vz: hot ? between(k, 3, 8) : between(k, 6, 13),
      drag: 0.32,
      delay: slams + t * afloat * 0.86,
      life: hot ? between(k, 0.5, 1.1) : between(k, 2.4, 5),
      size: hot ? between(k, 1, 2.4) : between(k, 1.6, 4),
      ramp: hot ? Ramp.Fire : Ramp.Smoke,
    });
  }

  // 5. Air boils up, more and more, and the sea closes.
  const under = seconds * 0.9;
  for (let i = count(k, 260, 24); i > 0; i--) {
    const t = Math.sqrt(k.random());
    k.particle({
      ...at(
        between(k, -0.62, 0.62) * (1.1 - t * 0.55),
        between(k, -0.9, 0.9) * (1.2 - t * 0.3),
      ),
      vz: between(k, 0.2, 1),
      delay: slams + t * (under * 1.12 - slams),
      life: between(k, 0.4, 1.1),
      size: between(k, 0.5, 1.6),
      ramp: Ramp.Foam,
    });
  }
  k.blast({
    kind: BlastKind.Whirl,
    x,
    y,
    size: half * 1.5,
    life: 6.5,
    delay: under * 0.86,
  });

  // 6. All is over. Then its boilers go, down there.
  const last = seconds * 1.13;
  k.flash(x, y, length * 2.4, 1.3, last);
  k.blast({
    kind: BlastKind.Column,
    x,
    y,
    size: length * 0.44,
    life: 3.2,
    delay: last,
    angle: 0.25,
  });
  k.blast({
    kind: BlastKind.Nova,
    x,
    y,
    size: half * 2.3,
    life: 2,
    delay: last,
    angle: 1,
    color: [0.86, 0.94, 1],
  });
  rollOut(k, x, y, 40, length * 0.7, Ramp.Foam, last);

  return overboard(k, length, blows);
}

/** Its planes, thrown to all sides. */
function overboard(k: Kitchen, length: number, delay: number): Thrown[] {
  const turn = k.random() * TAU;
  return Array.from({ length: PLANES }, (_, i) => ({
    heading: turn + (i + between(k, -0.3, 0.3)) * (TAU / PLANES),
    way: length * between(k, 0.75, 1.35),
    seconds: between(k, 1.7, 2.5),
    delay: delay + i * 0.05,
  }));
}
