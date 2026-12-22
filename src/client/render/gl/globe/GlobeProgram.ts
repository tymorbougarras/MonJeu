/** A shader program that takes its uniforms by name, as one plain object. */

import { createProgram } from "../utils/GlUtils";

export type Uniforms = Readonly<Record<string, number | readonly number[]>>;

export class GlobeProgram {
  private readonly program: WebGLProgram;
  private readonly slots = new Map<
    string,
    { at: WebGLUniformLocation; type: number }
  >();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vert: string,
    frag: string,
    name: string,
  ) {
    this.program = createProgram(gl, vert, frag, `Globe.${name}`);
    const n = gl.getProgramParameter(this.program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(this.program, i);
      const at = info && gl.getUniformLocation(this.program, info.name);
      if (info && at) this.slots.set(info.name, { at, type: info.type });
    }
  }

  use(...sets: Uniforms[]): void {
    this.gl.useProgram(this.program);
    for (const s of sets) this.set(s);
  }

  /** Those the shader doesn't read are left out. */
  set(values: Uniforms): void {
    const gl = this.gl;
    for (const name in values) {
      const slot = this.slots.get(name);
      if (slot === undefined) continue;
      const v = values[name];
      if (typeof v === "number") {
        if (slot.type === gl.FLOAT) gl.uniform1f(slot.at, v);
        else gl.uniform1i(slot.at, v);
      } else if (v.length === 2) gl.uniform2f(slot.at, v[0], v[1]);
      else gl.uniform3f(slot.at, v[0], v[1], v[2]);
    }
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

/** A buffer of instances of four-number attributes, over an optional mesh. */
export class Instances {
  readonly data: Float32Array;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buf: WebGLBuffer;
  private readonly mesh: WebGLBuffer | null = null;
  count = 0;

  /** `corners`: two numbers a point, attribute 0; the rest comes after. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly most: number,
    private readonly floats: number,
    corners?: Float32Array,
  ) {
    this.data = new Float32Array(most * floats);
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    let slot = 0;
    if (corners) {
      this.mesh = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.mesh);
      gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      slot = 1;
    }
    this.buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let o = 0; o < floats; o += 4, slot++) {
      const size = Math.min(4, floats - o);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, size, gl.FLOAT, false, floats * 4, o * 4);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
  }

  clear(): void {
    this.count = 0;
  }

  /** False once full. */
  push(...values: number[]): boolean {
    if (this.count >= this.most) return false;
    this.data.set(values, this.count * this.floats);
    this.count++;
    return true;
  }

  upload(): void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.data,
      0,
      this.count * this.floats,
    );
  }

  draw(mode: number, points: number): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(mode, 0, points, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.buf);
    if (this.mesh) this.gl.deleteBuffer(this.mesh);
  }
}
