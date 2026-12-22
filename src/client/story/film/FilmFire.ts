import { FIRE_RGB as FIRE, SMOKE_RGB as SMOKE } from "./FilmBombs";
import type { Rgb } from "./FilmLand";
import { FilmPen, PALE } from "./FilmPen";
import { PICTURE } from "./FilmTimes";

/** What burns on the ground of the film: scars, fronts, land just taken. */

const ASH: Rgb = [58, 46, 52];
const SPRAY: Rgb = [214, 236, 240];

/** 0..1, always the same for the same numbers. */
export function chance(a: number, b: number, c = 0): number {
  let h =
    Math.imul(a | 0, 374761393) ^
    Math.imul(b | 0, 668265263) ^
    Math.imul(c | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 1911520717);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Where a bomb fell: ash and a few embers, gone a little later. */
export function scorch(
  pen: FilmPen,
  cx: number,
  cy: number,
  reach: number,
  age: number,
  seed: number,
): void {
  const left = 1 - age / 4.5;
  if (age < 0.3 || left <= 0) return;
  const r = reach * 0.92;
  for (let y = Math.floor(cy - r); y <= cy + r; y++) {
    if (y < 0 || y >= PICTURE.map) continue;
    for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const far = Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / r;
      const grain = chance(x, y, 3);
      if (far + grain * 0.35 > 1) continue;
      if (!FilmPen.sieve(x, y, left * 1.5)) continue;
      const ember = chance(x, y, seed) > 0.93 && age < 2.6;
      pen.dot(x, y, ember ? FIRE[3] : ASH, ember ? 0.9 : 0.62);
    }
  }
}

/** Guns along a front: short flashes, sparks and a little smoke. */
export function sparks(
  pen: FilmPen,
  cx: number,
  cy: number,
  spread: number,
  power: number,
  isSea: boolean,
  now: number,
  seed: number,
): void {
  const beat = Math.floor(now * 15);
  const many = Math.round(2 + power * 7);
  for (let n = 0; n < many; n++) {
    // Each lives four beats, its turn not the others'.
    const turn = beat + n;
    const born = Math.floor(turn / 4);
    const step = turn % 4;
    const a = chance(born, n, seed) * Math.PI * 2;
    const d = Math.sqrt(chance(born, n, seed + 1)) * spread;
    const x = Math.round(cx + Math.cos(a) * d);
    const y = Math.round(cy + Math.sin(a) * d * 0.8);
    if (y >= PICTURE.map - 2) continue;
    const c = isSea && n % 2 === 0 ? SPRAY : FIRE[[0, 1, 3, 4][step]];
    pen.dot(x, y, c);
    if (step === 0 || step === 1) {
      pen.dot(x - 1, y, FIRE[2]);
      pen.dot(x + 1, y, FIRE[2]);
      pen.dot(x, y - 1, FIRE[2]);
      pen.dot(x, y + 1, FIRE[2]);
      if (step === 0 && power > 0.5) {
        pen.dot(x - 2, y, FIRE[3], 0.7);
        pen.dot(x + 2, y, FIRE[3], 0.7);
        pen.dot(x, y - 2, FIRE[3], 0.7);
        pen.dot(x, y + 2, FIRE[3], 0.7);
      }
    } else if (!isSea) pen.dot(x, y - step, SMOKE[1], 0.6);
  }
}

/** Colours of the land that has just been taken, from the instant it is. */
export function glow(part: number, isWar: boolean): { c: Rgb; a: number } {
  if (!isWar) return { c: PALE, a: 0.4 * (1 - part) };
  const c = FIRE[Math.min(4, 2 + Math.floor(part * 2.6))];
  return { c, a: 0.8 * (1 - part) + 0.06 };
}
