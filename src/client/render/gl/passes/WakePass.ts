/**
 * WakePass — the wake of every ship under way: a ribbon laid along the way it
 * came, so that it bends where the ship turned; its foam is worked out by the
 * shader. Filled by UnitPass, which knows where ships are and glides them from
 * tile to tile; drawn just under them.
 */

import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { Course } from "../units/Courses";
import type { Glide } from "../units/Glide";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { withGlide } from "../utils/UnitShaders";

import fragSrc from "../shaders/wake/wake.frag.glsl?raw";
import vertSrc from "../shaders/wake/wake.vert.glsl?raw";

export interface Wake {
  /** How the ship glides. */
  course: Course;
  /** Where it was before, the latest first: x, y, x, y... */
  path: readonly number[];
  /** Size of the ship as it is drawn, tiles. */
  length: number;
  width: number;
  /** 0..1, 1 at full speed: as the tick comes, and at its end. */
  from: number;
  to: number;
}

const FLOATS = 17;
/** Reach of a wake in lengths of its ship: at rest, and what full speed adds
 *  (wake.frag.glsl). */
export const REACH = { least: 0.9, power: 1.5 };
/** How far from its line each side of a wake is, so far behind the bow. */
const ARMS = `
float armAt(float back, float hull, float beam) {
  return beam * 0.3 + hull * 0.21 * pow(max(0.0, back / hull), 0.85);
}`;
const program = (source: string) =>
  shaderSrc(withGlide(source).replace("#include_arms", ARMS), {
    REACH_LEAST: REACH.least,
    REACH_POWER: REACH.power,
  });
/** From the middle of a ship to its bow, in lengths of it. */
const BOW = 0.44;
/** Share of the way to its new power a wake goes in one tick. */
const EASE = 0.12;
/** Slow ships don't move every tick: this much is full speed already. */
const FULL_AT = 0.45;

/** How strong each ship's wake is, from whether it moved. */
export class WakePower {
  private powers = new Map<number, number>();
  private next = new Map<number, number>();

  /** For each ship, once a tick or more; 0..1, as it comes and at its end. */
  of(id: number, moved: boolean): [number, number] {
    const was = this.powers.get(id) ?? 0;
    const now = this.next.get(id) ?? was + ((moved ? 1 : 0) - was) * EASE;
    this.next.set(id, now);
    return [Math.min(1, was / FULL_AT), Math.min(1, now / FULL_AT)];
  }

  /** A tick begins: ships not asked for during the last one are forgotten. */
  turn(): void {
    this.powers = this.next;
    this.next = new Map();
  }
}

/**
 * One wake as pieces of a ribbon, `FLOATS` numbers each: both ends of a piece
 * (x, y, x, y), the way across at each (unit vectors, longer in a bend), how
 * far behind the middle of the ship each is, its length, its width, its power
 * and how it glides along its own axis (wake.vert.glsl).
 */
export function layRibbon(w: Wake, into: number[]): void {
  const c = w.course;
  const cos = Math.cos(c.heading);
  const sin = Math.sin(c.heading);
  const power = Math.max(w.from, w.to);
  const reach = (REACH.least + REACH.power * power - BOW) * w.length;
  const ahead = (BOW + 0.1) * w.length;
  const xs = [c.x + cos * ahead, c.x];
  const ys = [c.y + sin * ahead, c.y];
  const behind = [-ahead, 0];
  for (let i = 0; i < w.path.length; i += 2) {
    const n = xs.length - 1;
    const step = Math.hypot(w.path[i] - xs[n], w.path[i + 1] - ys[n]);
    if (step < w.length * 0.08) continue;
    xs.push(w.path[i]);
    ys.push(w.path[i + 1]);
    behind.push(behind[n] + step);
    if (behind[n + 1] > reach) break;
  }
  const last = xs.length - 1;
  if (behind[last] < reach) {
    // It has not come that far yet: straight on from there.
    const more = reach - behind[last];
    const d = Math.max(behind[last] - behind[last - 1], 1e-3);
    xs.push(xs[last] + ((xs[last] - xs[last - 1]) / d) * more);
    ys.push(ys[last] + ((ys[last] - ys[last - 1]) / d) * more);
    behind.push(reach);
  }
  const n = xs.length;
  const wayX: number[] = [];
  const wayY: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const d = Math.max(behind[i + 1] - behind[i], 1e-3);
    wayX.push((xs[i] - xs[i + 1]) / d);
    wayY.push((ys[i] - ys[i + 1]) / d);
  }
  // Across at each point: halfway between the pieces it joins.
  const acrossX: number[] = [];
  const acrossY: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1);
    const b = Math.min(n - 2, i);
    const x = -(wayY[a] + wayY[b]);
    const y = wayX[a] + wayX[b];
    const l = Math.max(Math.hypot(x, y), 1e-3);
    const nx = x / l;
    const ny = y / l;
    const bend = Math.max(0.6, nx * -wayY[b] + ny * wayX[b]);
    acrossX.push(nx / bend);
    acrossY.push(ny / bend);
  }
  const along = (x: number, y: number) => x * cos + y * sin;
  const from = along(c.lastX - c.x, c.lastY - c.y);
  const lastSpeed = along(c.lastVx, c.lastVy);
  const speed = along(c.vx, c.vy);
  for (let i = 0; i < n - 1; i++) {
    into.push(xs[i], ys[i], xs[i + 1], ys[i + 1]);
    into.push(acrossX[i], acrossY[i], acrossX[i + 1], acrossY[i + 1]);
    into.push(behind[i], behind[i + 1], w.length, w.width, w.from, w.to);
    into.push(from, lastSpeed, speed);
  }
}

export class WakePass {
  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation | null;
  private uGlide: WebGLUniformLocation | null;
  private uPart: WebGLUniformLocation | null;
  private uPixel: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private vao: WebGLVertexArrayObject;
  private quad: WebGLBuffer;
  private buf: DynamicInstanceBuffer;
  private count = 0;
  private readonly pieces: number[] = [];

  constructor(
    private gl: WebGL2RenderingContext,
    /** The map's bytes, one a tile: bit 7 is land. */
    private readonly terrainBytesTex: WebGLTexture,
  ) {
    this.program = createProgram(
      gl,
      program(vertSrc),
      program(fragSrc),
      "WakePass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uGlide = gl.getUniformLocation(this.program, "uGlide");
    this.uPart = gl.getUniformLocation(this.program, "uPart");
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
    let at = 0;
    for (const [i, size] of [4, 4, 4, 2, 3].entries()) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, size, gl.FLOAT, false, FLOATS * 4, at);
      gl.vertexAttribDivisor(1 + i, 1);
      at += size * 4;
    }
    gl.bindVertexArray(null);
  }

  /** Every wake there is, once a tick. */
  set(wakes: readonly Wake[]): void {
    const { pieces } = this;
    pieces.length = 0;
    for (const w of wakes) layRibbon(w, pieces);
    this.count = pieces.length / FLOATS;
    if (this.count === 0) return;
    this.buf.ensureCapacity(this.count);
    const d = this.buf.float32;
    d.set(pieces);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, pieces.length);
  }

  /** `glide`, `part`: TickClock.ts. `pixel`: tiles. `time`: seconds. */
  draw(
    cameraMatrix: Float32Array,
    glide: Glide,
    part: number,
    pixel: number,
    time: number,
  ): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform4f(this.uGlide, ...glide);
    gl.uniform1f(this.uPart, part);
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
