/**
 * Where the ground is still hot after a bomb, by squares. All that works on
 * the heat (its cooling, its glow, its light) keeps to them: a bomb is felt on
 * a hundredth of the map, and what is done over all of it is done for nothing.
 */

import type { TerrainRect } from "../../types";

/** Side of a square, tiles. */
export const HOT_SQUARE = 64;
/** The heat of a tile when a bomb has just fallen; it ends at 0. */
const FRESH = 255;
const COLD = -2;
/** A tile of it changed since the last pass: that one only sets its heat. */
const TOUCHED = -1;

export class HotGround {
  private readonly wide: number;
  private readonly tall: number;
  /** How much each square has cooled since a tile of it last changed. */
  private readonly cooled: Float32Array;
  private hot: TerrainRect[] | null = [];

  constructor(
    readonly mapW: number,
    readonly mapH: number,
  ) {
    this.wide = Math.ceil(mapW / HOT_SQUARE);
    this.tall = Math.ceil(mapH / HOT_SQUARE);
    this.cooled = new Float32Array(this.wide * this.tall).fill(COLD);
  }

  /** The bomb's mark came or went on that tile. */
  touch(x: number, y: number): void {
    const at =
      Math.floor(y / HOT_SQUARE) * this.wide + Math.floor(x / HOT_SQUARE);
    if (this.cooled[at] === COLD) this.hot = null;
    this.cooled[at] = TOUCHED;
  }

  clear(): void {
    this.cooled.fill(COLD);
    this.hot = [];
  }

  /**
   * `rects` have cooled by so much. A square is left one pass after it is cold:
   * the heat is kept in two pictures that take turns, and both have to be.
   */
  cool(by: number): void {
    const { cooled } = this;
    for (let i = 0; i < cooled.length; i++) {
      if (cooled[i] === COLD) continue;
      if (cooled[i] === TOUCHED) cooled[i] = 0;
      else if (cooled[i] < FRESH) cooled[i] += by;
      else {
        cooled[i] = COLD;
        this.hot = null;
      }
    }
  }

  get isCold(): boolean {
    return this.rects().length === 0;
  }

  /** The squares put together, tiles; none covers another. */
  rects(): readonly TerrainRect[] {
    return (this.hot ??= this.gathered());
  }

  private gathered(): TerrainRect[] {
    const { wide, tall, cooled, mapW, mapH } = this;
    const out: TerrainRect[] = [];
    /** Those that end on the row above, by where they begin. */
    let above = new Map<number, TerrainRect>();
    for (let y = 0; y < tall; y++) {
      const here = new Map<number, TerrainRect>();
      for (let x = 0; x < wide; x++) {
        if (cooled[y * wide + x] === COLD) continue;
        const from = x;
        while (x < wide && cooled[y * wide + x] !== COLD) x++;
        const w = Math.min(mapW, x * HOT_SQUARE) - from * HOT_SQUARE;
        const h = Math.min(mapH, (y + 1) * HOT_SQUARE) - y * HOT_SQUARE;
        const over = above.get(from);
        if (over?.w === w) {
          over.h += h;
          here.set(from, over);
          continue;
        }
        const r = { x: from * HOT_SQUARE, y: y * HOT_SQUARE, w, h };
        out.push(r);
        here.set(from, r);
      }
      above = here;
    }
    return out;
  }
}

/** A part of a picture or of the screen, pixels. */
export interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A picture of the whole map, of a pixel to `scale` by `scale` tiles. */
export interface HeatPicture {
  w: number;
  h: number;
  scale: number;
  /** How many of its pixels the hot ground shines on, all round it. */
  reach: number;
}

/**
 * The parts of `picture` that hold any of the hot ground in view, and where
 * they are on a target of `width` by `height` pixels, for a camera that doesn't
 * turn (mat3, by columns). Null when all that is in view is cold.
 */
export function hotInView(
  hot: HotGround,
  picture: HeatPicture,
  camera: Float32Array,
  width: number,
  height: number,
): { parts: Part[]; screen: Part } | null {
  const parts: Part[] = [];
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (const r of hot.rects()) {
    const part = partOf(r, picture);
    // Where it is on screen: the picture is stretched over all of the map.
    const across = (at: number) =>
      (((at / picture.w) * hot.mapW * camera[0] + camera[6] + 1) / 2) * width;
    const down = (at: number) =>
      (((at / picture.h) * hot.mapH * camera[4] + camera[7] + 1) / 2) * height;
    const [left, right] = ends(across(part.x), across(part.x + part.w), width);
    const [low, high] = ends(down(part.y), down(part.y + part.h), height);
    if (right <= left || high <= low) continue;
    parts.push(part);
    x0 = Math.min(x0, left);
    y0 = Math.min(y0, low);
    x1 = Math.max(x1, right);
    y1 = Math.max(y1, high);
  }
  if (parts.length === 0) return null;
  return { parts, screen: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

function partOf(r: TerrainRect, { w, h, scale, reach }: HeatPicture): Part {
  const x = Math.max(0, Math.floor(r.x / scale) - reach);
  const y = Math.max(0, Math.floor(r.y / scale) - reach);
  const right = Math.min(w, Math.ceil((r.x + r.w) / scale) + reach);
  const bottom = Math.min(h, Math.ceil((r.y + r.h) / scale) + reach);
  return { x, y, w: right - x, h: bottom - y };
}

function ends(a: number, b: number, most: number): [number, number] {
  return [
    Math.max(0, Math.floor(Math.min(a, b))),
    Math.min(most, Math.ceil(Math.max(a, b))),
  ];
}

/** Draws the six corners of what is bound, in these parts of the target. */
export function drawIn(
  gl: WebGL2RenderingContext,
  parts: readonly Part[],
): void {
  gl.enable(gl.SCISSOR_TEST);
  for (const { x, y, w, h } of parts) {
    gl.scissor(x, y, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  gl.disable(gl.SCISSOR_TEST);
}
