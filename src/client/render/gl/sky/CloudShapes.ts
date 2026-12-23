/**
 * The outlines of the clouds and the branches of the lightning, made once at
 * the start: small pictures of how thick a cloud is, that the sky's shaders
 * cut into pixels.
 */

import { Dice, smooth } from "../places/Dice";

/** Outlines, the last ones long bands. */
export const SHAPES = 8;
export const BANDS = 3;
/** Side of one, texels: half as wide again as it is tall. */
export const SHAPE_W = 96;
export const SHAPE_H = 64;

/** SHAPES pictures one below the other, one byte a texel. */
export function cloudShapes(): Uint8Array {
  const data = new Uint8Array(SHAPE_W * SHAPE_H * SHAPES);
  for (let n = 0; n < SHAPES; n++) {
    const puffs = puffsOf(n);
    for (let y = 0; y < SHAPE_H; y++) {
      for (let x = 0; x < SHAPE_W; x++) {
        let thick = 0;
        for (const p of puffs) {
          const d = Math.hypot(x - p.x, (y - p.y) * 1.15) / p.r;
          if (d < 1) thick += (1 - d * d) ** 2;
        }
        const rough =
          smooth(x / 13, y / 10, 910 + n) * 0.5 +
          smooth(x / 6, y / 5, 930 + n) * 0.3 +
          smooth(x / 2.7, y / 2.4, 950 + n) * 0.2;
        // Eaten at the edges, uneven in the middle.
        const v =
          Math.min(1, thick) * 0.95 +
          (rough - 0.5) * 1.15 * Math.min(1, thick * 5) -
          0.2;
        // Nothing touches the frame, or it would be cut off in a line.
        const edge = Math.min(1, x / 7, y / 6, (95 - x) / 7, (63 - y) / 6);
        data[(n * SHAPE_H + y) * SHAPE_W + x] =
          255 * Math.max(0, Math.min(1, v * 1.2)) * Math.max(0, edge);
      }
    }
  }
  return data;
}

/** The part each outline fills of its picture, left, top, right and bottom,
 *  0..1: nothing is drawn around it. */
export function framesOf(shapes: Uint8Array): number[][] {
  return Array.from({ length: SHAPES }, (_, n) => {
    let [left, top, right, bottom] = [SHAPE_W, SHAPE_H, 0, 0];
    for (let y = 0; y < SHAPE_H; y++) {
      for (let x = 0; x < SHAPE_W; x++) {
        if (shapes[(n * SHAPE_H + y) * SHAPE_W + x] === 0) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    // A texel more: the shaders smooth between two.
    return [
      Math.max(0, left - 1) / SHAPE_W,
      Math.max(0, top - 1) / SHAPE_H,
      Math.min(SHAPE_W, right + 2) / SHAPE_W,
      Math.min(SHAPE_H, bottom + 2) / SHAPE_H,
    ];
  });
}

/** How thick a cloud is over a tile, 0..1: what the shaders see (cloud.glsl,
 *  thickAt()), to the nearest texel. */
export function thicknessAt(
  outlines: Uint8Array,
  cloud: {
    x: number;
    y: number;
    wide: number;
    tall: number;
    shape: number;
    mirrored: boolean;
    strength: number;
  },
  x: number,
  y: number,
): number {
  let u = (x - cloud.x) / cloud.wide / 2 + 0.5;
  const v = (y - cloud.y) / cloud.tall / 2 + 0.5;
  if (u < 0 || v < 0 || u >= 1 || v >= 1) return 0;
  if (cloud.mirrored) u = 1 - u;
  const col = Math.min(SHAPE_W - 1, Math.floor(u * SHAPE_W));
  const row = cloud.shape * SHAPE_H + Math.floor(v * SHAPE_H);
  const thick = outlines[row * SHAPE_W + col] / 255;
  return Math.max(0, thick - (1 - cloud.strength) * 0.75);
}

function puffsOf(n: number): { x: number; y: number; r: number }[] {
  const d = new Dice(n, 940);
  const puffs: { x: number; y: number; r: number }[] = [];
  if (n >= SHAPES - BANDS) {
    // A front: thick at one end, fraying at the other, a little bent.
    const lean = 0.25 + d.next() * 0.3;
    const bend = (d.next() - 0.5) * 22;
    for (let i = 0; i < 11; i++) {
      const t = i / 10;
      const u = t * 2 - 1;
      puffs.push({
        x: 48 + u * 36,
        y: 32 + u * 36 * lean + (1 - u * u) * bend + (d.next() - 0.5) * 7,
        r: 17 - 9 * t + d.next() * 4,
      });
    }
    return puffs;
  }
  puffs.push({ x: 46 + d.next() * 5, y: 31 + d.next() * 4, r: 22 });
  const many = 5 + Math.floor(d.next() * 4);
  for (let i = 0; i < many; i++) {
    const a = ((i + d.next() * 0.7) / many) * Math.PI * 2;
    const far = 0.45 + d.next() * 0.55;
    puffs.push({
      x: 48 + Math.cos(a) * 31 * far,
      y: 32 + Math.sin(a) * 17 * far,
      r: 9 + d.next() * 10,
    });
  }
  return puffs;
}

/** Bolts, one beside the other. */
export const BOLTS = 8;
export const BOLT_W = 24;
export const BOLT_H = 40;

/** How bright each pixel of a bolt is: 255 its stem, less its branches. The
 *  foot is in the middle of the last row. */
export function boltShapes(): Uint8Array {
  const wide = BOLT_W * BOLTS;
  const data = new Uint8Array(wide * BOLT_H);
  const put = (n: number, x: number, y: number, v: number) => {
    const col = Math.round(x);
    if (col < 0 || col >= BOLT_W || y < 0 || y >= BOLT_H) return;
    const at = y * wide + n * BOLT_W + col;
    data[at] = Math.max(data[at], v);
  };
  for (let n = 0; n < BOLTS; n++) {
    const d = new Dice(n, 950);
    // From the ground up, in short straight runs that never agree.
    let x = BOLT_W / 2;
    let y = BOLT_H - 1;
    let way = d.next() < 0.5 ? -1 : 1;
    let forks = d.whole(1, 3);
    while (y >= 0) {
      const run = d.whole(2, 8);
      // Now nearly straight, now almost flat.
      const steep = d.next() ** 1.6 * 1.7;
      if (forks > 0 && y < BOLT_H - 9 && d.next() < 0.55) {
        forks--;
        branch(put, n, x, y, d.next() < 0.7 ? -way : way, d);
      }
      for (let i = 0; i < run && y >= 0; i++, y--) {
        const next = Math.min(BOLT_W - 4, Math.max(3, x + way * steep));
        const to = Math.round(next);
        for (let c = Math.round(x); c !== to; c += Math.sign(to - c)) {
          put(n, c, y, 255);
        }
        put(n, to, y, 255);
        x = next;
      }
      if (d.next() < 0.7) way = -way;
    }
  }
  return data;
}

/** A branch falls away from the stem and dies before the ground. */
function branch(
  put: (n: number, x: number, y: number, v: number) => void,
  n: number,
  x: number,
  y: number,
  way: number,
  d: Dice,
): void {
  const long = d.whole(4, 12);
  let bx = x;
  for (let i = 1; i <= long; i++) {
    bx += way * d.next() * 1.3;
    if (y + i >= BOLT_H - 3) return;
    put(n, bx, y + i, 180 - i * 8);
  }
}
