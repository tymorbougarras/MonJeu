import { FIRE_RAMP, SMOKE_RAMP } from "../../render/gl/effects/ramp";
import type { BombKind } from "../Chronicle";
import type { Rgb } from "./FilmLand";
import { clamp, FilmPen, PALE, soft } from "./FilmPen";
import { BLAST, PICTURE } from "./FilmTimes";

/**
 * The fire of the film: bombs and fronts, in the colours of the game's own
 * (effects/ramp.ts). A blast is a few balls of fire lit from the up-left that
 * swell, cool step by step into smoke and leave as dots.
 */

const colors = (ramp: readonly string[]): Rgb[] =>
  ramp.map((hex) => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  });
const FIRE = colors(FIRE_RAMP);
const SMOKE = colors(SMOKE_RAMP);
/** Uneven parts of a blow's ring. */
const LOBES = 11;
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

/**
 * A bomb, `age` seconds after it fell, at this place of the picture; `reach`
 * in pixels of it.
 */
export function blast(
  pen: FilmPen,
  cx: number,
  cy: number,
  kind: BombKind,
  reach: number,
  age: number,
  seed: number,
): void {
  const { lasts } = BLAST[kind];
  if (age < 0 || age > lasts) return;
  if (
    cx < -3 * reach ||
    cx > PICTURE.w + 3 * reach ||
    cy < -3 * reach ||
    cy > PICTURE.map + 3 * reach
  ) {
    return;
  }
  const life = age / lasts;
  if (kind === "hydrogen") light(pen, cx, cy, reach * 3.2, 1 - age / 0.9);
  ring(pen, cx, cy, reach, age, kind === "hydrogen" ? 0.95 : 0.6, seed);
  if (age < 0.1) {
    ball(pen, cx, cy, reach * (0.7 + age * 4), seed, () => PALE, 0);
    return;
  }
  const great = kind === "hydrogen";
  const grown = 1 - Math.exp(-age * (great ? 3.2 : 5));
  // A great cloud climbs: seen a little from the south, it goes up the sheet.
  const up = great ? reach * 1.05 * soft((age - 0.15) / 1.3) : 0;
  const puffs: { x: number; y: number; r: number; late: number }[] = [];
  const crown = great ? 9 : 5;
  if (great) {
    for (let i = 0; i < 4; i++) {
      const at = i / 4;
      puffs.push({
        x: cx + (chance(seed, i, 5) - 0.5) * reach * 0.16,
        y: cy - up * at,
        r: reach * (0.3 - 0.07 * at) * grown,
        late: 0.18,
      });
    }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + chance(seed, i, 6);
      puffs.push({
        x: cx + Math.cos(a) * reach * 0.85 * grown,
        y: cy + Math.sin(a) * reach * 0.34 * grown,
        r: reach * 0.24 * grown,
        late: 0.3,
      });
    }
  }
  for (let i = 0; i < crown; i++) {
    const a = (i / crown) * Math.PI * 2 + chance(seed, i, 1) * 0.9;
    const out = reach * (0.34 + 0.2 * chance(seed, i, 2)) * grown;
    puffs.push({
      x: cx + Math.cos(a) * out,
      y: cy - up + Math.sin(a) * out * 0.62,
      r: reach * (0.36 + 0.16 * chance(seed, i, 3)) * grown,
      late: 0.12 * chance(seed, i, 4),
    });
  }
  puffs.push({ x: cx, y: cy - up, r: reach * 0.55 * grown, late: 0 });
  puffs.sort((a, b) => a.y - b.y);
  for (const [i, p] of puffs.entries()) {
    const cold = clamp(life * 1.25 + p.late);
    ball(
      pen,
      p.x,
      p.y,
      p.r,
      seed + i * 17,
      (shade, x, y) => {
        // White heat, then red in the shade; the smoke comes in patches.
        const lump = chance(Math.floor(x / 3), Math.floor(y / 3), seed + i);
        const step = cold * 7 + shade * 2.3 - 0.6;
        if (cold < 0.34 + lump * 0.3) {
          return FIRE[Math.max(0, Math.min(5, Math.floor(step)))];
        }
        const s = Math.floor(shade * 4.4 + (cold - 0.5) * 1.6 - 0.4);
        return SMOKE[Math.max(0, Math.min(SMOKE.length - 1, s))];
      },
      clamp((life - 0.6) / 0.4),
    );
  }
}

/** A lumpy ball lit from the up-left; `gone`: the part of it that left. */
function ball(
  pen: FilmPen,
  cx: number,
  cy: number,
  r: number,
  seed: number,
  colorOf: (shade: number, x: number, y: number) => Rgb,
  gone: number,
): void {
  if (r < 0.8) {
    pen.dot(Math.round(cx), Math.round(cy), colorOf(0.4, cx, cy));
    return;
  }
  const lumps = [0, 1, 2, 3, 4, 5, 6].map((k) => chance(seed, k, 9));
  const from = Math.floor(cy - r - 1);
  for (let y = from; y <= cy + r + 1; y++) {
    if (y < 0 || y >= PICTURE.map) continue;
    for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / r;
      const far = Math.sqrt(dx * dx + dy * dy);
      const turn = ((Math.atan2(dy, dx) / Math.PI + 1) / 2) * 6;
      const k = Math.floor(turn);
      const lump = lumps[k] + (lumps[(k + 1) % 6] - lumps[k]) * (turn - k);
      if (far > 0.82 + 0.2 * lump) continue;
      if (gone > 0 && FilmPen.sieve(x, y, gone * (0.7 + 0.5 * far))) continue;
      const shade = clamp(0.45 + (dx * 0.55 + dy * 0.75) * 0.62);
      pen.dot(x, y, colorOf(shade, x, y));
    }
  }
}

/** The blow running over the ground, thinner as it goes. */
function ring(
  pen: FilmPen,
  cx: number,
  cy: number,
  reach: number,
  age: number,
  lasts: number,
  seed: number,
): void {
  const t = age / lasts;
  if (t <= 0.05 || t >= 1) return;
  const r = reach * (0.8 + 2 * (1 - (1 - t) ** 2));
  const wide = Math.max(1, reach * 0.16 * (1 - t));
  const [x0, x1] = [Math.floor(cx - r - 2), Math.ceil(cx + r + 2)];
  for (let y = Math.floor(cy - r - 2); y <= cy + r + 2; y++) {
    if (y < 0 || y >= PICTURE.map) continue;
    for (let x = Math.max(0, x0); x <= Math.min(PICTURE.w - 1, x1); x++) {
      const [dx, dy] = [x + 0.5 - cx, (y + 0.5 - cy) * 1.12];
      const far = Math.hypot(dx, dy);
      if (Math.abs(far - r) > wide + r * 0.12) continue;
      // The ground doesn't let it run as fast everywhere.
      const turn = ((Math.atan2(dy, dx) / Math.PI + 1) / 2) * LOBES;
      const k = Math.floor(turn);
      const ease = turn - k;
      const [p, q] = [
        chance(seed, k % LOBES, 12),
        chance(seed, (k + 1) % LOBES, 12),
      ];
      const lobe = p + (q - p) * ease * ease * (3 - 2 * ease);
      const off = Math.abs(far - r * (0.9 + 0.2 * lobe));
      if (off > wide * (0.5 + lobe)) continue;
      if (!FilmPen.sieve(x, y, (0.35 + 0.8 * lobe) * (1 - t))) continue;
      pen.dot(x, y, PALE, 0.75 * (1 - t) + 0.1);
    }
  }
}

/** The land around a great fire, warm by steps. */
function light(
  pen: FilmPen,
  cx: number,
  cy: number,
  reach: number,
  power: number,
): void {
  if (power <= 0) return;
  for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
    if (y < 0 || y >= PICTURE.map) continue;
    for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
      const near = 1 - Math.hypot(x - cx, y - cy) / reach;
      if (near <= 0) continue;
      const lit = Math.ceil(near * power * 4) / 4;
      if (!FilmPen.sieve(x, y, near * power * 1.6 + 0.25)) continue;
      pen.dot(x, y, FIRE[2], lit * 0.34);
    }
  }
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
