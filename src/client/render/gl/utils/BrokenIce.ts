/**
 * The ice that bombs and ships broke, as the sea's shader sees it: a texel to
 * each climate cell (2 by 2 tiles), full where it is open. Nothing is made,
 * nor read by the shader, before the first ice is broken.
 *
 * The engine breaks the ice of a bomb in one tick, but its blast is drawn over
 * seconds: the hole opens as the blast gets there.
 */

import { CLIMATE_CELL } from "@sovnation/engine-lib/game/Seasons";
import { createTexture2D } from "./GlUtils";

/** A round hole that opens from its middle to its rim. */
export interface Hole {
  /** Its middle, tiles. */
  x: number;
  y: number;
  /** Seconds before it starts, and from the middle to the rim. */
  quiet: number;
  spread: number;
}

/** Holes opening at once; one more, and the oldest is open. */
export const OPENINGS = 6;

const OPEN = 255;

interface Opening extends Hole {
  reach: number;
  /** Milliseconds, on the page's clock. */
  from: number;
}

const endOf = (o: Opening) => o.from + o.spread * 1000;

export class BrokenIce {
  private tex: WebGLTexture | null = null;
  private cells = new Uint8Array(0);
  private readonly w: number;
  private readonly h: number;
  private openings: Opening[] = [];
  private readonly told = new Float32Array(OPENINGS * 4);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
  ) {
    this.w = Math.ceil(mapW / CLIMATE_CELL);
    this.h = Math.ceil(mapH / CLIMATE_CELL);
  }

  /** Null as long as no ice was broken. */
  texture(): WebGLTexture | null {
    return this.tex;
  }

  /** More of it is broken: at once, or as the blast of `hole` gets there.
   *  Returns how far the hole goes, tiles. */
  add(broken: Iterable<number>, hole: Hole | null, now: number): number {
    const { w, h } = this;
    this.make();
    let [x0, y0, x1, y1] = [w, h, -1, -1];
    let reach = 0;
    for (const cell of broken) {
      const x = cell % w;
      const y = Math.floor(cell / w);
      if (y >= h) continue;
      this.cells[cell] = OPEN;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      if (hole === null) continue;
      reach = Math.max(
        reach,
        Math.hypot(
          (x + 0.5) * CLIMATE_CELL - hole.x,
          (y + 0.5) * CLIMATE_CELL - hole.y,
        ),
      );
    }
    if (x1 < 0) return 0;
    this.upload(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    if (hole === null) return 0;
    this.openings.push({
      ...hole,
      reach: reach + CLIMATE_CELL,
      from: now + hole.quiet * 1000,
    });
    if (this.openings.length > OPENINGS) this.openings.shift();
    return reach;
  }

  /** All that is broken: the rest is whole again, or has thawed. */
  set(broken: ReadonlySet<number>): void {
    if (this.tex === null && broken.size === 0) return;
    this.make();
    this.cells.fill(0);
    for (const cell of broken) this.cells[cell] = OPEN;
    this.upload(0, 0, this.w, this.h);
  }

  isOpening(now: number): boolean {
    return this.openings.some((o) => endOf(o) > now);
  }

  /** What is still opening, four numbers each: its middle, how far it is open
   *  and how far it will be, tiles. */
  opening(now: number): Float32Array {
    this.told.fill(0);
    if (this.openings.length === 0) return this.told;
    this.openings = this.openings.filter((o) => endOf(o) > now);
    this.openings.forEach((o, i) => {
      const t = Math.max(0, now - o.from) / (o.spread * 1000);
      this.told.set([o.x, o.y, t * o.reach, o.reach], i * 4);
    });
    return this.told;
  }

  dispose(): void {
    if (this.tex !== null) this.gl.deleteTexture(this.tex);
    this.tex = null;
  }

  private make(): void {
    if (this.tex !== null) return;
    const { gl, w, h } = this;
    this.cells = new Uint8Array(w * h);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.tex = createTexture2D(gl, {
      width: w,
      height: h,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: this.cells,
      filter: gl.LINEAR,
    });
  }

  private upload(x: number, y: number, w: number, h: number): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.w);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      x,
      y,
      w,
      h,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.cells,
      y * this.w + x,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
  }
}
