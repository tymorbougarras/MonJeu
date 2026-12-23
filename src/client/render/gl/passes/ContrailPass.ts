/**
 * ContrailPass — the white threads planes leave behind them (units/Trails.ts):
 * one quad for each piece, drawn just under the planes.
 *
 * Pieces are added once and stay as they are; the shader fades them by the
 * game's time. The oldest are forgotten first: they lie in a ring, and only
 * the part of it that may still show is drawn.
 */

import contrailFragSrc from "../shaders/contrail/contrail.frag.glsl?raw";
import contrailVertSrc from "../shaders/contrail/contrail.vert.glsl?raw";
import type { Course } from "../units/Courses";
import type { Flying } from "../units/Flights";
import { type End, LONGEST, type Takes, Trails } from "../units/Trails";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram } from "../utils/GlUtils";

const FLOATS = 12;
const BYTES = FLOATS * 4;
/** CSS pixels a tile: threads don't show below the first, and as white as they
 *  are from the second on. From afar there are hundreds. */
const FROM_ZOOM = 1.4;
const FULL_ZOOM = 3.6;
/** From this near on it grows no wider on the screen, and only half as white:
 *  the plane comes first. */
const WIDEST_ZOOM = 6;
const HALF_ZOOM = 9;

/** A ring of pieces in a buffer of the graphics card. */
export class PieceRing {
  private data: Float32Array<ArrayBuffer>;
  /** Pieces ever added, and forgotten: their places are these, wrapped. */
  private added = 0;
  private dropped = 0;
  /** Those up to here are on the graphics card. */
  private sent = 0;

  constructor(private capacity: number) {
    this.data = new Float32Array(capacity * FLOATS);
  }

  get size(): number {
    return this.added - this.dropped;
  }

  get bytes(): number {
    return this.data.byteLength;
  }

  push(from: End, to: End, life: number, wide: number): void {
    if (this.size === this.capacity) this.grow();
    const o = (this.added++ % this.capacity) * FLOATS;
    write(this.data, o, from, to, life, wide);
  }

  /** Those left before `at` are forgotten. */
  forget(at: number): void {
    const { data, capacity } = this;
    while (this.dropped < this.added) {
      if (data[(this.dropped % capacity) * FLOATS + 5] > at) return;
      this.dropped++;
    }
  }

  clear(): void {
    this.dropped = this.sent = this.added;
  }

  private grow(): void {
    const more = new Float32Array(this.data.length * 2);
    const { capacity, dropped, added } = this;
    for (let i = dropped; i < added; i++) {
      const o = (i % capacity) * FLOATS;
      more.set(this.data.subarray(o, o + FLOATS), (i - dropped) * FLOATS);
    }
    this.data = more;
    this.capacity = capacity * 2;
    this.added = added - dropped;
    this.dropped = 0;
    this.sent = -1;
  }

  /** What is there, as one or two runs: first and how many. */
  runs(): [number, number][] {
    return this.split(this.dropped, this.added);
  }

  private split(from: number, to: number): [number, number][] {
    if (from === to) return [];
    const first = from % this.capacity;
    const n = to - from;
    const room = this.capacity - first;
    if (n <= room) return [[first, n]];
    return [
      [first, room],
      [0, n - room],
    ];
  }

  /** Sends what is new to the buffer that is bound. */
  send(gl: WebGL2RenderingContext): void {
    if (this.sent < 0) {
      gl.bufferData(gl.ARRAY_BUFFER, this.data, gl.DYNAMIC_DRAW);
    } else {
      for (const [first, n] of this.split(this.sent, this.added)) {
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          first * BYTES,
          this.data,
          first * FLOATS,
          n * FLOATS,
        );
      }
    }
    this.sent = this.added;
  }
}

function write(
  d: Float32Array,
  o: number,
  from: End,
  to: End,
  life: number,
  wide: number,
): void {
  d[o] = from.x;
  d[o + 1] = from.y;
  d[o + 2] = to.x;
  d[o + 3] = to.y;
  d[o + 4] = from.at;
  d[o + 5] = to.at;
  d[o + 6] = from.strength;
  d[o + 7] = to.strength;
  d[o + 8] = from.heading;
  d[o + 9] = to.heading;
  d[o + 10] = life;
  d[o + 11] = wide;
}

const UNIFORMS = ["uCamera", "uPixel", "uNow", "uStrength", "uWide"] as const;

export class ContrailPass {
  private readonly program: WebGLProgram;
  private readonly u: Record<
    (typeof UNIFORMS)[number],
    WebGLUniformLocation | null
  >;
  private readonly quad: WebGLBuffer;
  /** Pieces that are done. */
  private readonly ring = new PieceRing(1024);
  private readonly ringBuf: WebGLBuffer;
  private readonly ringVao: WebGLVertexArrayObject;
  /** Those that grow, a few for each plane, made anew every tick. */
  private growing = new Float32Array(256 * FLOATS);
  private growingCount = 0;
  private readonly growingBuf: WebGLBuffer;
  private readonly growingVao: WebGLVertexArrayObject;
  private readonly trails = new Trails();
  private lastNow = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** The map's bytes, one a tile. */
    private readonly terrainBytesTex: WebGLTexture,
  ) {
    this.program = createProgram(
      gl,
      contrailVertSrc,
      contrailFragSrc,
      "ContrailPass",
    );
    this.u = Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(this.program, name)]),
    ) as typeof this.u;
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTerrainBytes"), 0);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.ringBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.ring.bytes, gl.DYNAMIC_DRAW);
    this.ringVao = this.vaoOf();
    this.growingBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.growingBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.growing.byteLength, gl.DYNAMIC_DRAW);
    this.growingVao = this.vaoOf();
  }

  /** Of the buffer that is bound. */
  private vaoOf(): WebGLVertexArrayObject {
    const gl = this.gl;
    const buffer = gl.getParameter(gl.ARRAY_BUFFER_BINDING) as WebGLBuffer;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    this.pointAt(0);
    for (let i = 1; i <= 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
    return vao;
  }

  /** The pieces are read from this one on. */
  private pointAt(first: number): void {
    const gl = this.gl;
    for (let i = 0; i < 3; i++) {
      const at = first * BYTES + i * 16;
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, BYTES, at);
    }
  }

  /** Once a tick, with the planes as they are drawn from now on. `now`: the
   *  time it is drawn from, ticks; `from`: how far into the tick that is. */
  tick(
    planes: readonly { flying: Flying; course: Course }[],
    now: number,
    from: number,
  ): void {
    // Another game, or a long way through this one.
    if (now < this.lastNow || now > this.lastNow + LONGEST) {
      this.ring.clear();
      this.trails.clear();
    }
    this.lastNow = now;
    this.ring.forget(now - LONGEST);
    this.growingCount = 0;
    this.trails.step(planes, now, from, this.lasts, this.grows);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
    this.ring.send(gl);
    if (this.growingCount === 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.growingBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.growing,
      gl.DYNAMIC_DRAW,
      0,
      this.growingCount * FLOATS,
    );
  }

  private readonly lasts: Takes = (from, to, life, wide) =>
    this.ring.push(from, to, life, wide);

  private readonly grows: Takes = (from, to, life, wide) => {
    const o = this.growingCount++ * FLOATS;
    if (o + FLOATS > this.growing.length) {
      const more = new Float32Array(this.growing.length * 2);
      more.set(this.growing);
      this.growing = more;
    }
    write(this.growing, o, from, to, life, wide);
  };

  get shows(): boolean {
    return this.ring.size + this.growingCount > 0;
  }

  /** `now`: ticks, that along() is part of; `zoom`: CSS pixels a tile. */
  draw(cameraMatrix: Float32Array, now: number, zoom: number): void {
    const strength = Math.min(1, (zoom - FROM_ZOOM) / (FULL_ZOOM - FROM_ZOOM));
    if (strength <= 0 || !this.shows) return;
    const { gl, u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u.uCamera, false, cameraMatrix);
    gl.uniform1f(u.uPixel, effectPixel(zoom * 2) / 2);
    gl.uniform1f(u.uNow, now);
    const near = (zoom - WIDEST_ZOOM) / (HALF_ZOOM - WIDEST_ZOOM);
    gl.uniform1f(
      u.uStrength,
      strength * (1 - 0.5 * Math.min(1, Math.max(0, near))),
    );
    gl.uniform1f(u.uWide, Math.min(1, WIDEST_ZOOM / zoom));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainBytesTex);
    for (const [first, n] of this.ring.runs()) {
      gl.bindVertexArray(this.ringVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
      this.pointAt(first);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    }
    if (this.growingCount > 0) {
      gl.bindVertexArray(this.growingVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.growingCount);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.ringBuf);
    gl.deleteBuffer(this.growingBuf);
    gl.deleteVertexArray(this.ringVao);
    gl.deleteVertexArray(this.growingVao);
  }
}
