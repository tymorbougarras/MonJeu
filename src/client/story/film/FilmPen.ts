import { mixed, rgb, type Rgb, SIEVE } from "./FilmLand";
import type { Mask } from "./FilmLetters";
import { PICTURE } from "./FilmTimes";

/** The film's sheet of pixels, and what is drawn on it by hand. */

const { w: W, h: H } = PICTURE;

export const INK: Rgb = [23, 15, 25];
export const PALE: Rgb = [255, 250, 240];
export const CHAMPAGNE: Rgb = [240, 206, 128];
export const DIM: Rgb = [176, 160, 160];

export const clamp = (v: number) => Math.max(0, Math.min(1, v));
export const soft = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};

export interface Look {
  color: Rgb;
  alpha?: number;
  /** A dark edge all around, to be read over the map. */
  edge?: boolean;
  /** The part of it that shows: its dots come all over it at once, so that it
   *  is never half a word. */
  open?: number;
  /** -1: x is its left side; 0: its middle; 1: its right side. */
  from?: -1 | 0 | 1;
  /** Each pixel of the letters is this many. */
  times?: number;
}

export class FilmPen {
  readonly px: Uint32Array;
  private readonly edged = new WeakMap<Mask, Mask>();

  constructor(readonly sheet: { data: Uint8ClampedArray }) {
    const { data } = sheet;
    this.px = new Uint32Array(data.buffer, data.byteOffset, W * H);
  }

  dot(x: number, y: number, color: Rgb, alpha = 1): void {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    this.px[i] =
      alpha >= 1
        ? rgb(color[0], color[1], color[2])
        : this.over(i, color, alpha);
  }

  /** Over a clear pixel, a colour half there is a clearer one. */
  private over(i: number, color: Rgb, alpha: number): number {
    const under = this.px[i];
    if (under >>> 24 === 0) {
      const [r, g, b] = color;
      return (((alpha * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0;
    }
    return mixed(under, color, alpha);
  }

  /** A pixel with its light already in it, 0..1; `a` 0 only adds light. */
  lay(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const i = y * W + x;
    const under = this.px[i];
    const left = 1 - a;
    if (under >>> 24 === 0) {
      const all = Math.min(1, a + Math.max(r, g, b) * left);
      this.px[i] =
        (((all * 255) << 24) |
          (Math.min(255, (b * 255) / all) << 16) |
          (Math.min(255, (g * 255) / all) << 8) |
          Math.min(255, (r * 255) / all)) >>>
        0;
      return;
    }
    this.px[i] = rgb(
      Math.min(255, r * 255 + (under & 255) * left) | 0,
      Math.min(255, g * 255 + ((under >> 8) & 255) * left) | 0,
      Math.min(255, b * 255 + ((under >> 16) & 255) * left) | 0,
    );
  }

  box(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    color: Rgb,
    alpha = 1,
  ): void {
    const [a, b] = [Math.max(0, Math.round(x0)), Math.min(W, Math.round(x1))];
    const [c, d] = [Math.max(0, Math.round(y0)), Math.min(H, Math.round(y1))];
    for (let y = c; y < d; y++) {
      if (alpha >= 1) {
        if (b > a) {
          this.px.fill(rgb(color[0], color[1], color[2]), y * W + a, y * W + b);
        }
      } else for (let x = a; x < b; x++) this.dot(x, y, color, alpha);
    }
  }

  /** `y` is the foot of the letters. Returns its width. */
  text(mask: Mask, x: number, y: number, look: Look): number {
    const { color, alpha = 1, edge = false, open = 1, from = -1 } = look;
    const times = look.times ?? 1;
    const m = edge ? this.withEdge(mask) : mask;
    const grown = edge ? 1 : 0;
    const wide = mask.w * times;
    const left =
      Math.round(from < 0 ? x : from > 0 ? x - wide : x - wide / 2) -
      grown * times;
    const top = Math.round(y) - (mask.base + grown) * times;
    if (alpha <= 0 || open <= 0) return wide;
    for (let my = 0, i = 0; my < m.h; my++) {
      for (let mx = 0; mx < m.w; mx++, i++) {
        const on = m.on[i];
        if (on === 0) continue;
        if (open < 1 && !FilmPen.sieve(mx, my, open)) continue;
        const c = on === 2 || !edge ? color : INK;
        for (let k = 0; k < times * times; k++) {
          this.dot(
            left + mx * times + (k % times),
            top + my * times + Math.floor(k / times),
            c,
            alpha,
          );
        }
      }
    }
    return wide;
  }

  /** The letters (2) and the pixels all around them (1). */
  private withEdge(mask: Mask): Mask {
    let m = this.edged.get(mask);
    if (m !== undefined) return m;
    const [w, h] = [mask.w + 2, mask.h + 2];
    const on = new Uint8Array(w * h);
    for (let y = 0; y < mask.h; y++) {
      for (let x = 0; x < mask.w; x++) {
        if (mask.on[y * mask.w + x] === 0) continue;
        for (let k = 0; k < 9; k++) {
          const i = (y + Math.floor(k / 3)) * w + x + (k % 3);
          if (on[i] === 0) on[i] = 1;
        }
      }
    }
    for (let y = 0; y < mask.h; y++) {
      for (let x = 0; x < mask.w; x++) {
        if (mask.on[y * mask.w + x] !== 0) on[(y + 1) * w + x + 1] = 2;
      }
    }
    m = { w, h, base: mask.base + 1, on };
    this.edged.set(mask, m);
    return m;
  }

  /** Whether this pixel is one of the `part` that a shade of dots covers. */
  static sieve(x: number, y: number, part: number): boolean {
    return part > SIEVE[(y & 3) * 4 + (x & 3)];
  }
}
