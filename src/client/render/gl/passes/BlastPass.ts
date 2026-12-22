/**
 * BlastPass — every explosion, splash, wreck and colour wave on the map, one
 * quad each, all drawn by the same shader in the same pixels and colours
 * (blast.frag.glsl). The ground kinds are drawn first, the clouds over them.
 */

import { withRamps } from "../effects/ramp";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/blast/blast.frag.glsl?raw";
import vertSrc from "../shaders/blast/blast.vert.glsl?raw";

export enum BlastKind {
  /** A bomb's flash, fire and wave over the ground. */
  Ground = 0,
  /** The mushroom cloud that stands on it. */
  Cloud = 1,
  /** A ship, a plane, a building, a shell. */
  Burst = 2,
  /** Water thrown up. */
  Splash = 3,
  /** The sea closing over what went down. */
  Whirl = 4,
  /** A wave of a country's colour. */
  Nova = 5,
  /** An atom bomb's half globe of fire, then the smoke from its foot. */
  Dome = 6,
  /** A MIRV's warhead: a spear of light, blades of fire. */
  Lance = 7,
  /** The ground split open, glowing. */
  Molten = 8,
  /** Before a bomb falls: a shadow, rings closing, a point of light. */
  Omen = 9,
  /** A parachute in its country's colours. */
  Canopy = 10,
  /** A tower of water with fire in its heart. */
  Column = 11,
  /** Oil on the water, burning at its edges. */
  Slick = 12,
  /** Wide, pale ripples round a place: a sign for those who look from afar. */
  Beacon = 13,
  /** Something heavy and cold hits the ground: earth, dust, a crater. */
  Earth = 14,
  /** Lightning running over the ground from one point. */
  Arc = 15,
}

export interface Blast {
  kind: BlastKind;
  x: number;
  y: number;
  /** Tiles: a bomb's reach, a cloud's half height, a burst's radius. */
  size: number;
  /** Seconds on screen. */
  life: number;
  delay?: number;
  /** Speed of what happens inside: 1 for an atom bomb. */
  pace?: number;
  /**
   * For a Nova, 1 leaves it hollow; for an Omen, 1 is its last instant; for
   * a Column, how much fire there is in it; for a Slick, the way the ship
   * pointed; for a Beacon, the share of its size that stays clear.
   */
  angle?: number;
  /** For a Ground blast, the red is how brightly it lights the land around. */
  color?: readonly [number, number, number];
  /** To call it off later (`cancel`): the unit it announces. */
  tag?: number;
}

export interface LiveBlast extends Blast {
  /** Seconds on the effects' clock (`nowS`); it may still be to come. */
  born: number;
  seed: number;
}

interface Layer {
  vao: WebGLVertexArrayObject;
  buf: WebGLBuffer;
  count: number;
}

const FLOATS = 12;
const STRIDE = FLOATS * 4;
const NO_TINT = [1, 1, 1] as const;

export class BlastPass {
  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation | null;
  private uNow: WebGLUniformLocation | null;
  private uPixel: WebGLUniformLocation | null;
  private uDetail: WebGLUniformLocation | null;
  private quad: WebGLBuffer;
  /** What lies on the water, and all the rest. */
  private readonly low: Layer;
  private readonly high: Layer;
  /** The buffers hold the blasts that show until then. */
  private staleAt = -Infinity;
  private readonly data: Float32Array;
  private live: LiveBlast[] = [];
  private limit: number;
  private seeds = 0;

  constructor(
    private gl: WebGL2RenderingContext,
    private readonly capacity: number,
    private readonly nowS: () => number,
  ) {
    this.limit = capacity;
    this.data = new Float32Array(capacity * FLOATS);
    this.program = createProgram(gl, vertSrc, withRamps(fragSrc), "BlastPass");
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uNow = gl.getUniformLocation(this.program, "uNow");
    this.uPixel = gl.getUniformLocation(this.program, "uPixel");
    this.uDetail = gl.getUniformLocation(this.program, "uDetail");
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]),
      gl.STATIC_DRAW,
    );
    this.low = this.layer();
    this.high = this.layer();
  }

  private layer(): Layer {
    const { gl } = this;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, STRIDE, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    return { vao, buf, count: 0 };
  }

  /** At most this many at once (the map's quality). */
  setLimit(limit: number): void {
    this.limit = Math.max(0, Math.min(this.capacity, Math.floor(limit)));
  }

  add(blast: Blast): void {
    if (this.limit === 0) return;
    // Full: the smallest gives way, never a mushroom cloud for a splash.
    if (this.live.length >= this.limit) {
      const least = this.live.reduce((a, b) => (b.size < a.size ? b : a));
      if (least.size > blast.size) return;
      this.live.splice(this.live.indexOf(least), 1);
    }
    this.seeds = (this.seeds + 0.618034) % 1;
    this.live.push({
      ...blast,
      born: this.nowS() + (blast.delay ?? 0),
      seed: this.seeds,
    });
    this.staleAt = -Infinity;
  }

  /** What was announced won't come: its signs are taken away. */
  cancel(tag: number): void {
    this.live = this.live.filter((b) => b.tag !== tag);
    this.staleAt = -Infinity;
  }

  /**
   * `zoom`: CSS pixels a tile. `detail` false leaves out the dust (lowest quality). `low`: only what lies
   * on the water, under the ships; without it, all the rest.
   */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    detail: boolean,
    low: boolean,
  ): void {
    if (this.live.length === 0) return;
    const now = this.nowS();
    if (now >= this.staleAt) this.send(now);
    const { vao, count } = low ? this.low : this.high;
    if (count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uNow, now);
    gl.uniform1f(this.uPixel, effectPixel(zoom));
    gl.uniform1f(this.uDetail, detail ? 1 : 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.bindVertexArray(null);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** The shader plays them: they are sent when one comes or goes only. */
  private send(now: number): void {
    this.forget(now);
    this.staleAt = Infinity;
    const shown: LiveBlast[] = [];
    for (const b of this.live) {
      const begun = now >= b.born;
      if (begun) shown.push(b);
      this.staleAt = Math.min(this.staleAt, begun ? b.born + b.life : b.born);
    }
    // What lies on the ground first, then what stands, the nearest in front.
    shown.sort((a, b) => LAYER[a.kind] - LAYER[b.kind] || a.y - b.y);
    const first = shown.findIndex((b) => LAYER[b.kind] >= 0);
    const lows = first < 0 ? shown.length : first;
    this.fill(this.low, shown.slice(0, lows));
    this.fill(this.high, shown.slice(lows));
  }

  private fill(layer: Layer, shown: readonly LiveBlast[]): void {
    layer.count = shown.length;
    if (shown.length === 0) return;
    let o = 0;
    const d = this.data;
    for (const b of shown) {
      const c = b.color ?? NO_TINT;
      d[o++] = b.x;
      d[o++] = b.y;
      d[o++] = b.size;
      d[o++] = b.seed;
      d[o++] = b.kind;
      d[o++] = b.born;
      d[o++] = b.life;
      d[o++] = b.angle ?? 0;
      d[o++] = c[0];
      d[o++] = c[1];
      d[o++] = c[2];
      d[o++] = b.pace ?? 1;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, layer.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, o);
  }

  /** Every blast on the map now, to be shown elsewhere too. */
  get burning(): readonly LiveBlast[] {
    this.forget(this.nowS());
    return this.live;
  }

  /** Those that are over make room. */
  private forget(now: number): void {
    this.live = this.live.filter((b) => now - b.born < b.life);
  }

  /** Live blasts (for tests). */
  get count(): number {
    return this.live.length;
  }

  clear(): void {
    this.live = [];
    this.staleAt = -Infinity;
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteBuffer(this.quad);
    for (const { vao, buf } of [this.low, this.high]) {
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
    }
  }
}

/** Ground effects under the rest, clouds over everything; under zero, what
 *  ships float on. */
const LAYER: Record<BlastKind, number> = {
  [BlastKind.Beacon]: -3,
  [BlastKind.Slick]: -2,
  [BlastKind.Whirl]: -1,
  [BlastKind.Omen]: 0,
  [BlastKind.Molten]: 0,
  [BlastKind.Ground]: 1,
  [BlastKind.Nova]: 1,
  [BlastKind.Earth]: 3,
  [BlastKind.Arc]: 4,
  [BlastKind.Splash]: 3,
  [BlastKind.Burst]: 3,
  [BlastKind.Canopy]: 4,
  [BlastKind.Dome]: 4,
  [BlastKind.Cloud]: 4,
  [BlastKind.Lance]: 4,
  [BlastKind.Column]: 4,
};
