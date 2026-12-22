/**
 * ParticlePass — every spark, ember, puff and drop on the map, in one draw
 * call. A particle's flight is a formula the graphics card works out from its
 * birth, so each is sent once and costs the processor nothing afterwards.
 *
 * They live in a ring: when it is full the oldest gives way, so the cost has
 * a ceiling whatever happens on the map.
 */

import { withRamps } from "../effects/ramp";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/particles/particle.frag.glsl?raw";
import vertSrc from "../shaders/particles/particle.vert.glsl?raw";

/** How a particle's colour goes (particle.frag.glsl). */
export enum Ramp {
  Spark = 0,
  Fire = 1,
  Smoke = 2,
  Dust = 3,
  Foam = 4,
  Country = 5,
  Gold = 6,
  Ground = 7,
  Tracer = 8,
  /** Electric sparks. */
  Ice = 9,
  /** Clods of earth. */
  Earth = 10,
  /** A gold coin that spins as it goes. */
  Coin = 11,
  /** Slabs of sea ice (11 is a coin). */
  Floe = 12,
  /** A soldier on foot, in the shade of their country; some hold a torch. */
  Soldier = 13,
}

export interface Particle {
  x: number;
  y: number;
  /** Tiles a second. */
  vx?: number;
  vy?: number;
  /** Seconds to live. */
  life: number;
  /** Seconds before it is born. */
  delay?: number;
  /** Height above the ground, tiles, and climb, tiles a second. */
  z?: number;
  vz?: number;
  gravity?: number;
  /** Share of the speed lost each second, roughly. */
  drag?: number;
  /** Side, tiles. */
  size: number;
  ramp: Ramp;
  /** 0..1 each. */
  color?: readonly [number, number, number];
  /** 0..1, what sets it apart from its twins; any when left out. */
  seed?: number;
}

const FLOATS = 13;
const STRIDE = FLOATS * 4;

export class ParticlePass {
  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation | null;
  private uNow: WebGLUniformLocation | null;
  private uPixel: WebGLUniformLocation | null;
  private vao: WebGLVertexArrayObject;
  private buf: WebGLBuffer;
  private quad: WebGLBuffer;
  private data: Float32Array;
  private bytes: Uint8Array;
  /** Slots written since the last upload: from `sent` up to `next`. */
  private next = 0;
  private sent = 0;
  private wrapped = false;
  /** Times the ring started over since the last upload. */
  private laps = 0;
  /** The latest death among them all: past it there is nothing to draw. */
  private lastDeath = -Infinity;
  private limit: number;

  constructor(
    private gl: WebGL2RenderingContext,
    private readonly capacity: number,
    private readonly nowS: () => number,
  ) {
    this.limit = capacity;
    this.program = createProgram(
      gl,
      vertSrc,
      withRamps(fragSrc),
      "ParticlePass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uNow = gl.getUniformLocation(this.program, "uNow");
    this.uPixel = gl.getUniformLocation(this.program, "uPixel");
    this.data = new Float32Array(capacity * FLOATS);
    this.bytes = new Uint8Array(this.data.buffer);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STRIDE, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, STRIDE, 48);
    gl.vertexAttribDivisor(4, 1);
    gl.bindVertexArray(null);
  }

  /** At most this many alive (the map's quality). */
  setLimit(limit: number): void {
    const next = Math.max(0, Math.min(this.capacity, Math.floor(limit)));
    if (next === this.limit) return;
    this.limit = next;
    this.clear();
  }

  emit(p: Particle): void {
    if (this.limit === 0) return;
    if (this.next >= this.limit) {
      this.next = 0;
      this.wrapped = true;
      this.laps++;
    }
    const slot = this.next++;
    const born = this.nowS() + (p.delay ?? 0);
    const d = this.data;
    let o = slot * FLOATS;
    d[o++] = p.x;
    d[o++] = p.y;
    d[o++] = p.vx ?? 0;
    d[o++] = p.vy ?? 0;
    d[o++] = born;
    d[o++] = p.life;
    d[o++] = p.z ?? 0;
    d[o++] = p.vz ?? 0;
    d[o++] = p.size;
    d[o++] = p.drag ?? 0;
    d[o++] = p.gravity ?? 0;
    d[o++] = p.ramp;
    const b = o * 4;
    const c = p.color;
    this.bytes[b] = c ? c[0] * 255 : 255;
    this.bytes[b + 1] = c ? c[1] * 255 : 255;
    this.bytes[b + 2] = c ? c[2] * 255 : 255;
    this.bytes[b + 3] = p.seed === undefined ? slot * 97 : p.seed * 255;
    this.lastDeath = Math.max(this.lastDeath, born + p.life);
  }

  draw(cameraMatrix: Float32Array, pixel: number): void {
    const now = this.nowS();
    if (now >= this.lastDeath) {
      // All gone: start the ring over, so the next draw covers only new ones.
      if (this.next !== 0 || this.wrapped) this.clear();
      return;
    }
    const gl = this.gl;
    this.upload();
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uNow, now);
    gl.uniform1f(this.uPixel, pixel);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(
      gl.TRIANGLE_STRIP,
      0,
      4,
      this.wrapped ? this.limit : this.next,
    );
    gl.bindVertexArray(null);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Sends only the slots written since the last frame. */
  private upload(): void {
    if (this.sent === this.next && this.laps === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const send = (from: number, to: number) => {
      if (to <= from) return;
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        from * STRIDE,
        this.data,
        from * FLOATS,
        (to - from) * FLOATS,
      );
    };
    if (this.laps === 0) {
      send(this.sent, this.next);
    } else if (this.laps === 1 && this.next <= this.sent) {
      send(this.sent, this.limit);
      send(0, this.next);
    } else {
      send(0, this.limit);
    }
    this.sent = this.next;
    this.laps = 0;
  }

  /** Slots in use (for tests). */
  get count(): number {
    return this.wrapped ? this.limit : this.next;
  }

  clear(): void {
    this.next = 0;
    this.sent = 0;
    this.laps = 0;
    this.wrapped = false;
    this.lastDeath = -Infinity;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteBuffer(this.buf);
    gl.deleteBuffer(this.quad);
    gl.deleteVertexArray(this.vao);
  }
}
