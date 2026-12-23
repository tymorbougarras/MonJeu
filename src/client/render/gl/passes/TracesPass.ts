/**
 * TracesPass — what long wars leave on the ground (WarScars.ts), one small
 * square of the map at a time: only where there was a war, and nothing at all
 * in a world at peace. It lies on the borders, which it wears out too, and
 * under all that stands or moves.
 */

import { CELL, type Stretch } from "../effects/FrontLines";
import { COMES } from "../seasons/Soil";
import {
  type Ground,
  type Scar,
  SLOTS,
  TILES,
  type Trace,
  WarScars,
} from "../traces/WarScars";
import { effectPixel } from "../utils/EffectPixel";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import type { EffectLevel } from "./EffectsPass";
import type { LaidPicture } from "./SeasonsPass";

import laidSrc from "../shaders/seasons/laid.glsl?raw";
import fragSrc from "../shaders/traces/traces.frag.glsl?raw";
import vertSrc from "../shaders/traces/traces.vert.glsl?raw";

/** Squares across the picture that holds the marks. */
const ATLAS = 64;
const FLOATS = 5;
/** The squares are sent again this often, ticks: they change slowly. */
const SENT_EVERY = 10;
/** Not a mark from so far, and all of them from here on: pixels a tile. */
const FROM_ZOOM = 0.9;
const CLEAR_ZOOM = 2.2;

export class TracesPass {
  private readonly program: WebGLProgram;
  private readonly at: ReturnType<typeof uniformsOf>;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly places: WebGLBuffer;
  private readonly marks: WebGLTexture;
  private data = new Float32Array(256 * FLOATS);
  private count = 0;
  private sent = -Infinity;
  private level: EffectLevel = "full";
  /** Whether it was drawn when it was last asked for. */
  private shown = false;
  private readonly scars: WarScars;
  private readonly square = new Uint8Array(TILES);

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly mapW: number,
    private readonly mapH: number,
    /** R: where the borders are (BorderComputePass). */
    private readonly border: WebGLTexture,
    ownerAt: (x: number, y: number) => number,
    /** What is built in that square of so many tiles. */
    builtIn?: (x: number, y: number, side: number) => Iterable<Ground>,
  ) {
    this.scars = new WarScars(ownerAt, builtIn);
    const defines = { CELL, ATLAS, COMES };
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, defines),
      shaderSrc(fragSrc.replace("#include_laid", laidSrc), defines),
      "TracesPass",
    );
    this.at = uniformsOf(gl, this.program);
    this.marks = createTexture2D(gl, {
      width: ATLAS * CELL,
      height: (SLOTS / ATLAS) * CELL,
      internalFormat: gl.R8UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    this.quad = gl.createBuffer()!;
    this.places = gl.createBuffer()!;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    const stride = FLOATS * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  /** The ground torn at present. */
  torn(): Iterable<Scar> {
    return this.scars.scars.values();
  }

  /** What a war has left on a tile; null too when none of it is drawn. */
  markAt(x: number, y: number): Trace | null {
    return this.shown ? this.scars.markAt(x, y) : null;
  }

  setLevel(level: EffectLevel): void {
    this.level = level;
  }

  /** Once a tick of the game: the fronts as they stand. */
  tick(now: number, stretches: Iterable<Stretch>): void {
    // A PC that has none to spare doesn't count them either.
    if (this.level === "least") return;
    if (now < this.sent) this.sent = -Infinity;
    if (!this.scars.tick(now, stretches)) return;
    if (now - this.sent >= SENT_EVERY) this.sent = -Infinity;
  }

  /** `zoom`: screen pixels a tile. `now`: the game's tick. */
  draw(
    camera: Float32Array,
    zoom: number,
    now: number,
    light: Daylight,
    laid: LaidPicture | null = null,
  ): void {
    this.shown = this.level !== "least" && zoom >= FROM_ZOOM;
    if (!this.shown) return;
    if (this.sent === -Infinity) {
      this.sent = now;
      this.send(light);
    }
    if (this.count === 0) return;
    const { gl, at } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uPixel"), effectPixel(zoom));
    const near = (zoom - FROM_ZOOM) / (CLEAR_ZOOM - FROM_ZOOM);
    gl.uniform1f(at("uClear"), 0.45 + 0.55 * Math.min(1, near));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.marks);
    gl.uniform1i(at("uMarks"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.border);
    gl.uniform1i(at("uBorder"), 1);
    // Never read without one, but a picture of whole numbers left there by
    // another pass would have the whole drawing refused.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, laid?.picture ?? this.border);
    gl.uniform1i(at("uLaid"), 2);
    gl.uniform1i(at("uCovered"), laid === null ? 0 : 1);
    gl.uniform1f(at("uSecond"), laid?.second ?? 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  private send(light: Daylight): void {
    const { gl, scars } = this;
    if (scars.changed.size > 0) {
      gl.bindTexture(gl.TEXTURE_2D, this.marks);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      for (const slot of scars.changed) {
        this.square.set(scars.marks.subarray(slot * TILES, (slot + 1) * TILES));
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          (slot % ATLAS) * CELL,
          Math.floor(slot / ATLAS) * CELL,
          CELL,
          CELL,
          gl.RED_INTEGER,
          gl.UNSIGNED_BYTE,
          this.square,
        );
      }
      scars.changed.clear();
    }
    const all = scars.scars;
    if (all.size * FLOATS > this.data.length) {
      this.data = new Float32Array(all.size * 2 * FLOATS);
    }
    let o = 0;
    for (const { x, y, slot, worn } of all.values()) {
      this.data[o++] = x;
      this.data[o++] = y;
      this.data[o++] = slot;
      this.data[o++] = worn;
      this.data[o++] = lightAt(light, x / this.mapW, y / this.mapH);
    }
    this.count = all.size;
    if (o === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.places);
    gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW, 0, o);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.marks);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.places);
    gl.deleteVertexArray(this.vao);
  }
}
