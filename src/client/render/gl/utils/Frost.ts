/**
 * The frost of each place, for season.glsl: how deep the winter must be to
 * freeze it, and what a cold wave freezes besides, whatever the calendar. A
 * texel to each cell of the climate (2 by 2 tiles). The second only exists
 * from the first cold wave on.
 *
 * The engine closes a strait in one tick. Here loose floes come first, then
 * the ice takes from the banks to the middle; it goes the other way round.
 */

import { CLIMATE_CELL, climateOf } from "@sovnation/engine-lib/game/Seasons";
import { createTexture2D } from "./GlUtils";

/** Seconds of the game the ice takes from the banks to the middle, and in one
 *  place. */
export const SPREADS = 2.6;
export const TAKES = 1.4;
/** Cells around it told that it is near: the sea's shader draws floes adrift
 *  some tiles beyond the ice. */
const AROUND = 7;
const NEAR = 1;
/** As in season.glsl: a cold wave makes ice from there on. */
const COLD_ICE = (10 / 24) * 255;

interface Turn {
  /** Seconds after the start, from the banks on. */
  delay: Map<number, number>;
  /** It freezes, or thaws. */
  cold: boolean;
  from: number;
}

export class Frost {
  readonly texture: WebGLTexture;
  private readonly w: number;
  private readonly h: number;
  /** Rows of cells north of it. */
  private readonly equator: number;
  private readonly frost: Uint8Array;
  /** Frost and cold side by side, once there is some. */
  private texels: Uint8Array | null = null;
  private cold: ReadonlySet<number> = new Set();
  private near: ReadonlySet<number> = new Set();
  private turns: Turn[] = [];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    private readonly isLand: (x: number, y: number) => boolean,
  ) {
    const { width, height, frost, equator } = climateOf({
      width: () => mapW,
      height: () => mapH,
    });
    this.w = width;
    this.h = height;
    this.equator = equator;
    this.frost = frost;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.texture = createTexture2D(gl, {
      width,
      height,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: frost,
      filter: gl.NEAREST,
    });
  }

  /** All that the cold waves freeze now. `now`: seconds of the game. */
  setCold(cells: ReadonlySet<number>, now: number): void {
    const comes = [...cells].filter((c) => !this.cold.has(c));
    const goes = [...this.cold].filter((c) => !cells.has(c));
    this.cold = new Set(cells);
    this.tellAround();
    if (comes.length > 0) {
      this.turns.push({ delay: this.spread(comes), cold: true, from: now });
    }
    if (goes.length === 0) return;
    const delay = this.spread(goes);
    // The middle, which froze last, opens first.
    const last = Math.max(...delay.values());
    for (const [c, d] of delay) delay.set(c, last - d);
    this.turns.push({ delay, cold: false, from: now });
  }

  /** Moves the ice that is taking or going. */
  update(now: number): void {
    if (this.turns.length === 0) return;
    const { w } = this;
    const texels = this.widen();
    let [x0, y0, x1, y1] = [w, this.h, -1, -1];
    for (const { delay, cold, from } of this.turns) {
      for (const [cell, d] of delay) {
        const t = Math.min(1, Math.max(0, (now - from - d) / TAKES));
        const least = this.near.has(cell) ? NEAR : 0;
        const value = Math.max(least, Math.round(255 * (cold ? t : 1 - t)));
        if (texels[cell * 2 + 1] === value) continue;
        texels[cell * 2 + 1] = value;
        const x = cell % w;
        const y = Math.floor(cell / w);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
    // Back in time counts as over: another game, or a rewind.
    this.turns = this.turns.filter(
      ({ from }) => now >= from && now < from + SPREADS + TAKES,
    );
    if (x1 >= 0) this.upload(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  /** How cold a wave makes that cell, 0..255. */
  coldAt(cell: number): number {
    return this.texels?.[cell * 2 + 1] ?? 0;
  }

  /** Whether that water is ice, in a winter of these two depths (`Seasons`):
   *  as season.glsl draws it. */
  isIce(x: number, y: number, [north, south]: readonly number[]): boolean {
    const row = Math.floor(y / CLIMATE_CELL);
    const cell = row * this.w + Math.floor(x / CLIMATE_CELL);
    return (
      this.frost[cell] <= (row < this.equator ? north : south) ||
      this.coldAt(cell) > COLD_ICE
    );
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
  }

  private around(cell: number): number[] {
    const { w, h } = this;
    const x = cell % w;
    const y = Math.floor(cell / w);
    const out: number[] = [];
    if (x > 0) out.push(cell - 1);
    if (x < w - 1) out.push(cell + 1);
    if (y > 0) out.push(cell - w);
    if (y < h - 1) out.push(cell + w);
    return out;
  }

  private tellAround(): void {
    if (this.cold.size === 0 && this.near.size === 0) return;
    const near = new Set(this.cold);
    let edge = [...near];
    for (let i = 0; i < AROUND; i++) {
      const next: number[] = [];
      for (const c of edge) {
        for (const n of this.around(c)) {
          if (near.has(n)) continue;
          near.add(n);
          next.push(n);
        }
      }
      edge = next;
    }
    const texels = this.widen();
    for (const c of this.near) {
      if (!near.has(c) && texels[c * 2 + 1] === NEAR) texels[c * 2 + 1] = 0;
    }
    for (const c of near) {
      texels[c * 2 + 1] = Math.max(NEAR, texels[c * 2 + 1]);
    }
    this.near = near;
    this.upload(0, 0, this.w, this.h);
  }

  /** When the ice gets to each of these cells, from their banks. */
  private spread(cells: readonly number[]): Map<number, number> {
    const { w } = this;
    const left = new Set(cells);
    const bank = (c: number) =>
      this.isLand((c % w) * CLIMATE_CELL, Math.floor(c / w) * CLIMATE_CELL);
    let edge = cells.filter((c) => this.around(c).some(bank));
    if (edge.length === 0) edge = [...cells];
    const step = new Map<number, number>();
    let far = 0;
    for (; edge.length > 0; far++) {
      const next = new Set<number>();
      for (const c of edge) {
        left.delete(c);
        step.set(c, far);
      }
      for (const c of edge) {
        for (const n of this.around(c)) if (left.has(n)) next.add(n);
      }
      edge = [...next];
    }
    // Out at sea, cut off from every bank: with the last.
    for (const c of left) step.set(c, far);
    const last = Math.max(1, far);
    for (const [c, s] of step) step.set(c, (s / last) * SPREADS);
    return step;
  }

  /** The texture with room for the cold. */
  private widen(): Uint8Array {
    if (this.texels !== null) return this.texels;
    const { gl, w, h, frost } = this;
    const texels = new Uint8Array(w * h * 2);
    for (let i = 0; i < w * h; i++) texels[i * 2] = frost[i];
    this.texels = texels;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG8,
      w,
      h,
      0,
      gl.RG,
      gl.UNSIGNED_BYTE,
      texels,
    );
    return texels;
  }

  private upload(x: number, y: number, w: number, h: number): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.w);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      x,
      y,
      w,
      h,
      gl.RG,
      gl.UNSIGNED_BYTE,
      this.texels!,
      (y * this.w + x) * 2,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  }
}
