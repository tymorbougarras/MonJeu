/**
 * WakePass — the wake of every ship under way: one quad each, foam worked out
 * by the shader. Filled by UnitPass, which knows where ships are and glides
 * them from tile to tile; drawn just under them.
 */

import { DynamicInstanceBuffer } from "../DynamicBuffer";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/wake/wake.frag.glsl?raw";
import vertSrc from "../shaders/wake/wake.vert.glsl?raw";

export interface Wake {
  /** Tiles, now and a tick ago. */
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  /** Radians, y down. */
  heading: number;
  /** How far it turned during the tick, radians. */
  swing: number;
  /** Size of the ship as it is drawn, tiles. */
  length: number;
  width: number;
  /** 0..1: 1 at full speed. */
  power: number;
}

const FLOATS = 9;
/** Share of the way to its new power a wake goes in one tick. */
const EASE = 0.12;
/** Slow ships don't move every tick: this much is full speed already. */
const FULL_AT = 0.45;

/** How strong each ship's wake is, from whether it moved. */
export class WakePower {
  private powers = new Map<number, number>();
  private next = new Map<number, number>();

  /** Called once a tick for each ship; 0..1. */
  of(id: number, moved: boolean): number {
    const was = this.powers.get(id) ?? 0;
    const now = was + ((moved ? 1 : 0) - was) * EASE;
    this.next.set(id, now);
    return Math.min(1, now / FULL_AT);
  }

  /** Ends the tick: ships not asked for are forgotten. */
  turn(): void {
    this.powers = this.next;
    this.next = new Map();
  }
}

export class WakePass {
  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation | null;
  private uAlong: WebGLUniformLocation | null;
  private uPixel: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private vao: WebGLVertexArrayObject;
  private quad: WebGLBuffer;
  private buf: DynamicInstanceBuffer;
  private count = 0;

  constructor(
    private gl: WebGL2RenderingContext,
    /** The map's bytes, one a tile: bit 7 is land. */
    private readonly terrainBytesTex: WebGLTexture,
  ) {
    this.program = createProgram(gl, vertSrc, fragSrc, "WakePass");
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uAlong = gl.getUniformLocation(this.program, "uAlong");
    this.uPixel = gl.getUniformLocation(this.program, "uPixel");
    this.uTime = gl.getUniformLocation(this.program, "uTime");
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTerrainBytes"), 0);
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
    this.buf = new DynamicInstanceBuffer(gl, gl.createBuffer()!, 64, FLOATS);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, FLOATS * 4, 32);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
  }

  /** Every wake there is, once a tick. */
  set(wakes: readonly Wake[]): void {
    this.count = wakes.length;
    if (this.count === 0) return;
    this.buf.ensureCapacity(this.count);
    const d = this.buf.float32;
    let o = 0;
    for (const w of wakes) {
      d[o++] = w.x;
      d[o++] = w.y;
      d[o++] = w.lastX;
      d[o++] = w.lastY;
      d[o++] = w.heading;
      d[o++] = w.length;
      d[o++] = w.width;
      d[o++] = w.power;
      d[o++] = w.swing;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, o);
  }

  /** `along`: how far into the tick, 0..1. `pixel`: tiles. `time`: seconds. */
  draw(
    cameraMatrix: Float32Array,
    along: number,
    pixel: number,
    time: number,
  ): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uAlong, along);
    gl.uniform1f(this.uPixel, pixel);
    gl.uniform1f(this.uTime, time);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainBytesTex);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.buf.dispose();
    gl.deleteBuffer(this.quad);
    gl.deleteVertexArray(this.vao);
  }
}
