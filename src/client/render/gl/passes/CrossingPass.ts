/**
 * CrossingPass — draws the level crossings of places/Crossings.ts: what lies
 * between the rails for people to drive on, the line where they stop, and the
 * post with its arm, its lights and its cross. From near only: from afar a
 * road just runs over the tracks.
 */

import { type Crossing, type Gate, STANDS } from "../places/Crossings";
import { Grade } from "../places/Plan";
import crossingFragSrc from "../shaders/places/crossing.frag.glsl?raw";
import crossingVertSrc from "../shaders/places/crossing.vert.glsl?raw";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import type { Daylight } from "../utils/SunPosition";

const FLOATS = 13;
/** From the middle of the tracks to the edge of what people drive on, twelfths
 *  of a tile: a little farther than their bed (railroad.frag.glsl). */
const BED = 13;
const enum Part {
  Deck = 0,
  Line = 1,
  Gate = 2,
}

/** Of the sign beside the arm. */
const enum Lamps {
  Off = 0,
  On = 1,
  /** No sign at all. */
  None = 2,
}

/** Zooms between which the arms come. */
const GATES = [6.5, 8.5] as const;
export const GATES_FROM_ZOOM = GATES[0];

export class CrossingPass {
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buf: WebGLBuffer;
  private readonly at = new Map<string, WebGLUniformLocation | null>();
  private data = new Float32Array(64 * FLOATS);
  /** Decks and lines come first in the buffer. */
  private flat = 0;
  private gates = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    quad: WebGLBuffer,
    private readonly paints: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    defines: Record<string, number>,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(crossingVertSrc, { ...defines, BED }),
      shaderSrc(crossingFragSrc, { ...defines, BED }),
      "CrossingPass",
    );
    this.vao = gl.createVertexArray()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [4, 4, 4, 1].forEach((size, i) => {
      gl.enableVertexAttribArray(1 + i);
      const from = i * 16;
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, FLOATS * 4, from);
      gl.vertexAttribDivisor(1 + i, 1);
    });
    gl.bindVertexArray(null);
  }

  /** What there is of them in this picture; `bare`: the arms without their
   *  sign, for want of room. */
  send(
    crossings: readonly Crossing[],
    bare: ReadonlySet<Gate> = new Set(),
  ): void {
    this.flat = this.gates = 0;
    if (crossings.length === 0) return;
    const most = crossings.reduce(
      (n, { over, gates }) => n + over.length + 2 * gates.length,
      0,
    );
    if (this.data.length < most * FLOATS) {
      this.data = new Float32Array(most * FLOATS * 1.5);
    }
    for (const { over } of crossings) {
      for (const { x, y, ox, oy, span } of over) {
        const long = Math.hypot(span.bx - span.ax, span.by - span.ay);
        const ux = (span.bx - span.ax) / long;
        const uy = (span.by - span.ay) / long;
        this.put(Part.Deck, { x, y, ux, uy, span }, [ox, oy], 0, 0);
      }
    }
    for (const { gates } of crossings) {
      for (const g of gates) {
        if (g.span.grade === Grade.Track) continue;
        const [x, y] = [g.x - g.ux * STANDS, g.y - g.uy * STANDS];
        this.put(Part.Line, { ...g, x, y }, [0, 0], 0, 0);
      }
    }
    for (const { gates, low, shut } of crossings) {
      for (const g of gates) {
        const lamps = shut || low > 0.3 ? Lamps.On : Lamps.Off;
        this.put(Part.Gate, g, [0, 0], low, bare.has(g) ? Lamps.None : lamps);
      }
    }
    const { gl } = this;
    const all = (this.flat + this.gates) * FLOATS;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, all), gl.DYNAMIC_DRAW);
  }

  private put(
    part: Part,
    { x, y, ux, uy, span }: Gate,
    tracks: readonly [number, number],
    low: number,
    lamps: Lamps,
  ): void {
    const { wide, material, style, left } = span;
    const eased = low * low * (3 - 2 * low);
    this.data.set(
      [
        ...[x, y, ux, uy, ...tracks, wide / 2, part],
        ...[material, style, eased, lamps, left ? 1 : 0],
      ],
      (this.flat + this.gates) * FLOATS,
    );
    if (part === Part.Gate) this.gates++;
    else this.flat++;
  }

  /** Over the bed of the tracks, under their rails. `shows`: how much of the
   *  tracks does. */
  drawDecks(
    camera: Float32Array,
    zoom: number,
    shows: number,
    light: Daylight,
  ): void {
    this.draw(0, this.flat, camera, zoom, Math.min(1, shows * 1.5), 0, light);
  }

  /** The arms, over the trains that are behind them. */
  drawGates(
    camera: Float32Array,
    zoom: number,
    game: number,
    light: Daylight,
  ): void {
    const [from, full] = GATES;
    const shows = Math.min(1, (zoom - from) / (full - from));
    this.draw(this.flat, this.gates, camera, zoom, shows, game, light);
  }

  private uniform(name: string): WebGLUniformLocation | null {
    let at = this.at.get(name);
    if (at === undefined) {
      at = this.gl.getUniformLocation(this.program, name);
      this.at.set(name, at);
    }
    return at;
  }

  private draw(
    from: number,
    count: number,
    camera: Float32Array,
    zoom: number,
    alpha: number,
    game: number,
    { sun: mode, ambient, night }: Daylight,
  ): void {
    if (count === 0 || alpha <= 0) return;
    const { gl } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uniform("uCamera"), false, camera);
    gl.uniform1f(this.uniform("uAlpha"), alpha);
    gl.uniform1f(this.uniform("uGame"), game % 3600);
    gl.uniform2f(this.uniform("uMapSize"), this.mapW, this.mapH);
    const sun = mode.mode === "sun" ? mode : null;
    gl.uniform1i(this.uniform("uSunMode"), sun === null ? 0 : 1);
    if (sun !== null) {
      gl.uniform2f(this.uniform("uSun"), sun.longitude, sun.declination);
    }
    gl.uniform1f(this.uniform("uAmbient"), ambient);
    gl.uniform1f(this.uniform("uNightAmbient"), night);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paints);
    gl.uniform1i(this.uniform("uPaints"), 0);
    gl.bindVertexArray(this.vao);
    this.from(from);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    gl.bindVertexArray(null);
  }

  /** WebGL has no first instance: the attributes begin there instead. */
  private from(first: number): void {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [4, 4, 4, 1].forEach((size, i) => {
      const at = first * FLOATS * 4 + i * 16;
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, FLOATS * 4, at);
    });
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.buf);
  }
}
