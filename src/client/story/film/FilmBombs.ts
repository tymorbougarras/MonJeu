import { FIRE_RAMP, SMOKE_RAMP } from "../../render/gl/effects/ramp";
import type { BombKind } from "../Chronicle";
import { type Rgb, SIEVE } from "./FilmLand";
import type { FilmPen } from "./FilmPen";
import { BLAST, PICTURE } from "./FilmTimes";

/**
 * The bombs of the film are those of the game: the same fire on the ground,
 * the same mushroom, the same dome, by the same sums as the map's shader
 * (shaders/blast/blast.frag.glsl: ground, cloud, dome, lance), written here for
 * a sheet of pixels and played faster. What changes there changes here.
 */

type Vec = [number, number, number];
const parts = (hex: string): Vec => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const FIRE = FIRE_RAMP.map(parts);
const SMOKE = SMOKE_RAMP.map(parts);
export const FIRE_RGB: Rgb[] = FIRE.map(([r, g, b]) => [
  r * 255,
  g * 255,
  b * 255,
]);
export const SMOKE_RGB: Rgb[] = SMOKE.map(([r, g, b]) => [
  r * 255,
  g * 255,
  b * 255,
]);
const CREAM: Vec = [1, 0.96, 0.86];
const WHITE: Vec = [1, 0.995, 0.97];
const WARM: Vec = [1, 0.62, 0.28];
const SHINE: Vec = [1, 0.8, 0.55];
const DUST: [Vec, Vec] = [
  [0.7, 0.6, 0.52],
  [0.9, 0.81, 0.68],
];

const step = (ramp: Vec[], t: number) =>
  ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(t * ramp.length)))];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const { exp, floor, sqrt, abs, max, min } = Math;

function hash(x: number, y: number): number {
  let a = x * 0.1031;
  let b = y * 0.1031;
  a -= floor(a);
  b -= floor(b);
  const k = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
  a += k;
  b += k;
  const v = (a + b) * a;
  return v - floor(v);
}

function noise(x: number, y: number): number {
  const ix = floor(x);
  const iy = floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx;
  const low = hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx;
  return top * (1 - fy) + low * fy;
}

/** The pixel being worked out, its light already in it (0 adds light). */
let [oR, oG, oB, oA] = [0, 0, 0, 0];
function lay(c: Vec, a: number): void {
  const left = 1 - a;
  oR = c[0] * a + oR * left;
  oG = c[1] * a + oG * left;
  oB = c[2] * a + oB * left;
  oA = a + oA * left;
}
/** Light in a few flat bands. */
function shine(c: Vec, amount: number, d: number): void {
  const q = max(0, floor(amount * 5 + 0.25 + d * 0.5) / 5);
  oR += c[0] * q;
  oG += c[1] * q;
  oB += c[2] * q;
}
const clear = () => {
  oR = oG = oB = oA = 0;
};

/** Puffs of smoke, each its middle and its size: they are the same for every
 *  pixel of an instant. */
class Heap {
  private n = 0;
  private readonly at = new Float64Array(32 * 3);
  private low = Infinity;
  private high = -Infinity;

  clear(): void {
    this.n = 0;
    this.low = Infinity;
    this.high = -Infinity;
  }

  add(cx: number, cy: number, r: number): void {
    this.at.set([cx, cy, r], this.n);
    this.n += 3;
    this.low = min(this.low, cy - r);
    this.high = max(this.high, cy + r);
  }

  /** The nearest wins: where on it, and how deep inside. */
  meet(x: number, y: number): void {
    if (y < this.low || y > this.high) return;
    const { at, n } = this;
    for (let i = 0; i < n; i += 3) {
      const r = at[i + 2];
      const qy = (y - at[i + 1]) / r;
      if (qy > 1 || qy < -1) continue;
      const qx = (x - at[i]) / r;
      const m = 1 - qx * qx - qy * qy;
      if (m > bz) {
        bx = qx;
        by = qy;
        bz = m;
      }
    }
  }
}
let [bx, by, bz] = [0, 0, 0];
const [cap, collar, foot] = [new Heap(), new Heap(), new Heap()];
const [far, close] = [new Heap(), new Heap()];

/** Everything a blast asks for each of its pixels, `y` up. */
interface At {
  t: number;
  /** 0..1 of its life. */
  life: number;
  size: number;
  seed: number;
}

function ground(x: number, y: number, d: number, at: At, warm: number): void {
  const { t, size, seed } = at;
  const r = sqrt(x * x + y * y);
  const front = 1.95 * (1 - exp(-1.9 * t));
  const thin = max(0.07 * (1 - t * 0.35), 1 / size);
  const behind = front - r;
  const ball = 0.98 * sqrt(clamp(t / 0.5, 0, 1));
  const lit = exp(-t * 1.5) * 0.95 * warm;
  if (lit > 0.05) shine(WARM, smooth(2.2, 0.1, r) * lit, d);
  const white = t < 0.17 && r < (0.35 + t * 6) * (0.4 + 0.6 * warm);
  // Nothing but that light: most of the land around.
  if (!white && r > ball * 1.24 && (behind < -thin || behind > 0.75)) return;
  const big = noise(x * 3.2 + seed * 31, y * 3.2 + seed * 31);
  const f = 8.5 * max(1, size / 34);
  const fine = noise(x * f + seed * 57, y * f + seed * 57);
  const rough = big * 0.6 + fine * 0.4;
  const worn = 1 - smooth(0.7, 2.1, t);
  if (behind > 0) {
    shine(SHINE, max(0, 1 - behind / 0.42) * worn * 0.55 * warm, 0.5);
    if (behind < 0.75) {
      const roll = noise(
        Math.atan2(y, x) * 5,
        (behind - t * 0.35) * 5 + seed * 20,
      );
      if (
        roll * 0.75 + fine * 0.35 + (d - 0.5) * 0.12 >
        0.42 + behind * 0.75 + (1 - worn) * 0.6
      ) {
        lay(DUST[fine > 0.55 ? 1 : 0], 0.72);
      }
    }
  }
  if (abs(behind) < thin && worn * 1.2 > 0.25 + big * 0.6) lay(CREAM, 0.95);

  const cool = smooth(0.2, 2.3, t);
  const edge = ball * (0.72 + rough * 0.52);
  if (r < edge) {
    const inside = r / max(edge, 0.01);
    const left =
      1 - inside * 0.45 - cool * 1.25 + (rough - 0.5) * 0.75 + (d - 0.5) * 0.1;
    if (left > 0) {
      const k = 0.8 - left * 0.8 + inside * 0.12 + (d - 0.5) * 0.14;
      lay(step(FIRE, clamp(k, 0, 0.8)), 1);
    }
  }
  if (white) {
    const wide = (0.35 + t * 6) * (0.4 + 0.6 * warm);
    if (r < wide * (0.82 + d * 0.18)) {
      lay(r < wide * 0.86 ? WHITE : step(FIRE, 0.2), 1);
    }
  }
}

function heapCloud({ t, seed }: At): void {
  const up = 1 - exp(-0.95 * t);
  const wide = 0.36 + 0.56 * (1 - exp(-0.75 * t));
  const top = 0.18 + 1.66 * up + t * 0.02;
  const skirt = 0.35 + 0.8 * (1 - exp(-1.1 * t));
  const pick = floor(seed * 97);
  cap.clear();
  collar.clear();
  foot.clear();
  for (let i = 0; i < 9; i++) {
    const f = (i - 4) / 4;
    const n = hash(i, pick);
    const bob = Math.sin(t * 0.8 + n * 6.28) * 0.025;
    cap.add(
      f * wide * 0.98,
      top - wide * (0.1 + 0.1 * n) - f * f * wide * 0.12 + bob,
      wide * (0.27 + 0.1 * n) * (1 - 0.22 * f * f),
    );
  }
  for (let i = 0; i < 7; i++) {
    const f = (i - 3) / 3;
    const n = hash(i + 11, pick);
    cap.add(
      f * wide * 0.66,
      top + wide * (0.2 + 0.1 * n) * (1 - f * f * 0.55),
      wide * (0.3 + 0.12 * n),
    );
  }
  if (up > 0.45) {
    const cw = 0.3 * smooth(0.45, 0.85, up);
    for (let i = 0; i < 5 && cw > 0; i++) {
      const f = (i - 2) / 2;
      collar.add(
        f * cw,
        top * 0.55 - f * f * 0.02,
        cw * 0.3 * (1 - 0.35 * abs(f)),
      );
    }
  }
  for (let i = 0; i < 11; i++) {
    const f = (i - 5) / 5;
    const n = hash(i + 20, pick);
    foot.add(
      f * skirt,
      0.02 - (1 - f * f) * 0.1 + n * 0.05,
      (0.1 + 0.09 * n) * (1 - 0.35 * f * f) * (0.7 + 0.5 * up),
    );
  }
}

function cloud(x: number, y: number, d: number, at: At): void {
  const { t, life, size, seed } = at;
  const up = 1 - exp(-0.95 * t);
  const wide = 0.36 + 0.56 * (1 - exp(-0.75 * t));
  const top = 0.18 + 1.66 * up + t * 0.02;
  const skirt = 0.35 + 0.8 * (1 - exp(-1.1 * t));
  if (y > top + wide * 0.75) return;
  // Between its cap and its foot there is only the stem.
  const isStem = y > 0.35 && y < top - wide * 0.65;
  if (abs(x) > (isStem ? 0.5 : max(wide * 1.4, skirt + 0.25))) return;
  const px = x + (noise(x * 5.5 + seed * 40, y * 5.5 - t * 0.9) - 0.5) * 0.17;
  const py = y + (noise(x * 5.5 - t * 0.5, y * 5.5 + seed * 70) - 0.5) * 0.17;
  bx = by = bz = 0;
  cap.meet(px, py);
  const bodyY = clamp(py / max(top, 0.01), 0, 1);
  if (py > -0.02 && py < top && bz <= 0) {
    const stem =
      (0.12 + 0.2 * (1 - bodyY) ** 2.4 + 0.16 * bodyY ** 5) *
      (0.55 + 0.45 * up);
    const q = px / stem;
    const m = 1 - q * q;
    if (m > 0) {
      bx = q;
      by = 0.15 * Math.sin(py * 26 - t * 3);
      bz = m * 0.8;
    }
  }
  collar.meet(px, py);
  foot.meet(px, py);
  if (bz <= 0.02) return;
  const g = 13 * max(1, size / 30);
  const grain = noise(x * g + seed * 40, y * g - t * 1.2) - 0.5;
  const lit = 0.52 - bx * 0.3 + by * 0.42 + bz * 0.16;
  const shade = clamp(lit + grain * 0.5 + (d - 0.5) * 0.16, 0, 1);
  const under = clamp(0.45 - by * 0.6, 0, 1);
  const heat = 1 - smooth(0.35, 3.2 + under * 3, t + (1 - under) * 0.7);
  const gone = smooth(0.5, 1, life) * 1.5;
  const holds = bz * 0.55 + (grain + 0.5) * 0.55 + bodyY * 0.25 + d * 0.12;
  if (gone > holds) return;
  lay(
    heat + grain * 0.35 > 0.2 + shade * 0.32 + (d - 0.5) * 0.12
      ? step(FIRE, clamp((1 - heat) * 0.62 + (1 - shade) * 0.42, 0, 0.8))
      : step(SMOKE, 1 - shade),
    life > 0.55 ? 0.88 : 1,
  );
}

function heapDome({ t, seed }: At): void {
  far.clear();
  close.clear();
  if (t <= 0.55) return;
  const roll = 0.5 + 1.25 * (1 - exp(-0.85 * (t - 0.55)));
  const pick = floor(seed * 97);
  for (let i = 0; i < 26; i++) {
    const n = hash(i, pick);
    const a = (i + n * 0.7) * 0.24166;
    const s = Math.sin(a);
    const wide = roll * (0.93 + 0.14 * hash(i + 50, pick));
    (s > 0 ? far : close).add(
      Math.cos(a) * wide,
      s * wide * 0.46 + 0.05,
      (0.16 + 0.12 * n) * min(1, (t - 0.55) * 2) * (1 + t * 0.05),
    );
  }
}

function dome(x: number, y: number, d: number, at: At): void {
  const { t, life, size, seed } = at;
  const R = 0.92 * (1 - exp(-3.4 * t)) + 0.05 * t;
  const back: Vec = [0, 0, 0];
  const front: Vec = [0, 0, 0];
  if (t > 0.55) {
    const px = x + (noise(x * 6 + seed * 40, y * 6 - t) - 0.5) * 0.24;
    const py = y + (noise(x * 6 + t * 0.7, y * 6 + seed * 70) - 0.5) * 0.24;
    bx = by = bz = 0;
    far.meet(px, py);
    back[0] = bx;
    back[1] = by;
    back[2] = bz;
    bx = by = bz = 0;
    close.meet(px, py);
    front[0] = bx;
    front[1] = by;
    front[2] = bz;
  }
  // Neither smoke, nor dome, nor its ring.
  const around = R * 1.75 * 1.1;
  if (back[2] <= 0.03 && front[2] <= 0.03 && x * x + y * y > around * around) {
    return;
  }
  const gone = smooth(0.3, 1, life) * 1.6;
  const clump = noise(x * 3.4 + seed * 13, y * 3.4 + t * 0.2);
  const g = 13 * max(1, size / 30);
  const grain = noise(x * g + seed * 40, y * g - t) - 0.5;
  for (const heap of [back, front]) {
    if (heap === front) {
      const qx = x / max(R, 0.01);
      const qy = (y / max(R, 0.01)) * (y < 0 ? 2.3 : 1);
      const r2 = qx * qx + qy * qy;
      if (r2 < 1) {
        const z = sqrt(1 - r2);
        const s = 3.4 / (0.45 + z);
        const plate = noise(qx * s + seed * 20, qy * s + seed * 20 - t * 0.5);
        const crack = abs(plate - 0.5) * 2;
        const cool = smooth(0.25, 2.8, t);
        const open = smooth(1.35, 2.7, t) * 1.9;
        if (open < plate * 0.6 + (1 - max(qy, 0)) * 0.55 + d * 0.12) {
          const k =
            cool * 0.75 +
            (1 - z) * 0.22 +
            crack * cool * 0.55 +
            (d - 0.5) * 0.1 +
            grain * 0.12;
          lay(step(FIRE, clamp(k, 0, 0.84)), 1);
        }
      }
      const h = (t - 0.18) / 0.95;
      if (h > 0 && h < 1) {
        const wide = R * (0.95 + h * 0.75);
        const ring = abs(
          Math.hypot(x / wide, ((y - R * 0.42) * 3.6) / wide) - 1,
        );
        if (
          ring < 0.085 * (1 - h * 0.5) &&
          1.15 - h > d * 0.9 &&
          (y < R * 0.42 || abs(x) > R * 0.86)
        ) {
          lay(CREAM, 0.9);
        }
      }
    }
    const [hx, hy, hz] = heap;
    if (
      hz <= 0.03 ||
      gone >= hz * 0.45 + (grain + 0.5) * 0.35 + clump * 0.75 + d * 0.12
    ) {
      continue;
    }
    const shade = clamp(
      0.55 - hx * 0.3 + hy * 0.42 + hz * 0.16 + grain * 0.5 + (d - 0.5) * 0.16,
      0,
      1,
    );
    const warm = exp(-max(0, t - 0.6) * 0.95);
    lay(
      warm + grain * 0.4 > 0.42 + shade * 0.25
        ? step(FIRE, clamp(0.18 + (1 - shade) * 0.5 + (1 - warm) * 0.3, 0, 0.8))
        : step(SMOKE, 1 - shade),
      0.95,
    );
  }
}

/** A MIRV's warhead: a spear of light, then what it lit on the ground. */
function lance(x: number, y: number, d: number, at: At): void {
  const { t, size, seed } = at;
  const hit = t - 0.13;
  const down = 5 * (1 - clamp(t / 0.13, 0, 1));
  if (y > down && t < 0.9) {
    let w = hit < 0 ? 0.6 / size : 0.05 + 0.2 * exp(-7 * hit);
    w = max(0.5 / size, w * (1 + 0.9 * exp(-y * 2.6)));
    const off = abs(x);
    const torn = noise(x * 26 + seed * 40, y * 1.5 - t * 9);
    const left = 1 - smooth(0.12, 0.72, hit);
    const high = 1 - smooth(1.6, 4.9, y);
    if (hit < 0 || torn < left * 1.15 * (0.35 + 0.65 * high)) {
      if (off <= w * 0.45) lay(WHITE, 1);
      else if (off < w) lay(step(FIRE, 0.2 + hit * 0.5), 0.95);
      else if (off < w * 2.4) {
        shine(WARM, 0.55 * left * high * (1 - (off - w) / (w * 1.4)), d);
      }
    }
  }
}

/** One thing a bomb shows: when, how large, how much faster than the game. */
interface Layer {
  /** Once an instant, before its pixels. */
  first?: (at: At) => void;
  of: (x: number, y: number, d: number, at: At) => void;
  /** Its size, in the bomb's reach. */
  size: number;
  /** The game's seconds it lasts. */
  life: number;
  late: number;
  /** What it covers, in its own size: to the sides, over and under. */
  wide: number;
  over: number;
  under: number;
}

const LAYERS: Record<BombKind, readonly Layer[]> = {
  atom: [
    {
      of: (x, y, d, at) => ground(x, y, d, at, 0.85),
      size: 1,
      life: 2.4,
      late: 0,
      wide: 2.3,
      over: 2.3,
      under: 2.3,
    },
    {
      first: heapDome,
      of: dome,
      size: 0.95,
      life: 5.4,
      late: 0.12,
      wide: 2.1,
      over: 1.35,
      under: 1.1,
    },
  ],
  hydrogen: [
    {
      of: (x, y, d, at) => ground(x, y, d, at, 1),
      size: 1,
      life: 2.6,
      late: 0,
      wide: 2.3,
      over: 2.3,
      under: 2.3,
    },
    {
      first: heapCloud,
      of: cloud,
      size: 0.62,
      life: 6.6,
      late: 0.2,
      wide: 1.45,
      over: 2.7,
      under: 0.32,
    },
  ],
  mirv: [
    {
      of: (x, y, d, at) => ground(x, y, d, at, 0.35),
      size: 1.1,
      life: 2.4,
      late: 0.13,
      wide: 2.3,
      over: 2.3,
      under: 2.3,
    },
    {
      of: lance,
      size: 1,
      life: 0.95,
      late: 0,
      wide: 0.7,
      over: 5,
      under: 0.1,
    },
  ],
};

/** The game's seconds in one of the film's: its bombs burn that much faster. */
const PACE: Record<BombKind, number> = { atom: 2.6, hydrogen: 2.5, mirv: 1.7 };

/**
 * A bomb, `age` seconds of the film after it fell, at this place of the
 * picture; `reach` in pixels of it.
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
  if (age < 0 || age > BLAST[kind].lasts) return;
  const { w: W, map: MAP } = PICTURE;
  for (const layer of LAYERS[kind]) {
    const t = age * PACE[kind] - layer.late;
    if (t < 0 || t > layer.life) continue;
    const size = reach * layer.size;
    const at = {
      t,
      life: t / layer.life,
      size,
      // The shader's own is 0..1.
      seed: ((seed * 0.618) % 1) + 0.001,
    };
    layer.first?.(at);
    const x0 = max(0, floor(cx - layer.wide * size));
    const x1 = min(W - 1, floor(cx + layer.wide * size));
    const y0 = max(0, floor(cy - layer.over * size));
    const y1 = min(MAP - 1, floor(cy + layer.under * size));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        clear();
        const d = SIEVE[(y & 3) * 4 + (x & 3)];
        layer.of((x + 0.5 - cx) / size, (cy - y - 0.5) / size, d, at);
        if (oA > 0 || oR > 0) pen.lay(x, y, oR, oG, oB, oA);
      }
    }
  }
}
