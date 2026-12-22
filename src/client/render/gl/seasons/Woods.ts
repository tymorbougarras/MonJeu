/**
 * Where the trees of the woods stand, for what burns: the same count as the
 * shader that draws them (places/ground.frag.glsl, wooded()), so that a fire
 * keeps to them and to their glades.
 */

import { PX } from "../places/PlaceAtlas";
import { GLADE } from "../places/Wild";

/** Side of a glade, pixels of the places. */
const SIDE = GLADE * PX;

function dice(x: number, y: number): number {
  let h =
    Math.imul(Math.floor(x * 4) + 65536, 0x9e3779b1) +
    Math.imul(Math.floor(y * 4) + 65536, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 8) / 16777216;
}

function cloud(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const up = dice(i, j) * (1 - u) + dice(i + 1, j) * u;
  const down = dice(i, j + 1) * (1 - u) + dice(i + 1, j + 1) * u;
  return up * (1 - v) + down * v;
}

const along = (t: number, from: number, to: number): number => {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
};

type IsWood = (gx: number, gy: number) => boolean;

/** The woods among a glade and the eight round it. */
function each(
  x: number,
  y: number,
  isWood: IsWood,
  of: (gx: number, gy: number) => void,
): void {
  for (let gy = y - 1; gy <= y + 1; gy++) {
    for (let gx = x - 1; gx <= x + 1; gx++) if (isWood(gx, gy)) of(gx, gy);
  }
}

/** Whether trees grow at a pixel of the places. */
function wooded(px: number, py: number, isWood: IsWood): boolean {
  const x =
    px +
    60 * (cloud(px * 0.014, py * 0.014) - 0.5) +
    18 * (cloud(px * 0.045, py * 0.045) - 0.5);
  const y =
    py +
    60 * (cloud(px * 0.014 + 57, py * 0.014 + 57) - 0.5) +
    18 * (cloud(px * 0.045 + 33, py * 0.045 + 33) - 0.5);
  const far = (gx: number, gy: number): number =>
    (x / SIDE - gx - 0.5) ** 2 + (y / SIDE - gy - 0.5) ** 2;
  // The wood whose middle is the nearest, and what those round it add.
  let [wx, wy, near] = [0, 0, 0.7];
  each(Math.floor(x / SIDE), Math.floor(y / SIDE), isWood, (gx, gy) => {
    if (far(gx, gy) >= near) return;
    [wx, wy, near] = [gx, gy, far(gx, gy)];
  });
  if (near >= 0.7) return false;
  let shade = 0;
  each(wx, wy, isWood, (gx, gy) => {
    shade += Math.max(0, 1 - far(gx, gy)) ** 2;
  });
  const bay = along(cloud(px * 0.015 + 90, py * 0.015 + 90), 0.42, 0.85);
  const edge = 0.23 + 0.5 * cloud(px * 0.045 + 21, py * 0.045 + 21);
  if (shade < edge + 0.75 * bay) return false;
  return cloud(px * 0.024 + 5, py * 0.024 + 5) > 0.17;
}

/** How much of the two by two tiles round a point is under trees, 0..1. */
export function treesOf(isWood: IsWood): (x: number, y: number) => number {
  return (x, y) => {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const px = (x + (i & 1) - 0.5) * PX;
      const py = (y + (i >> 1) - 0.5) * PX;
      if (wooded(px, py, isWood)) n++;
    }
    return n / 4;
  };
}
