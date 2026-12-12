/**
 * Fx3DPass — SovNation's 3D effects: smoke trails behind SAM missiles, a
 * fireball burst where a SAM meets its target (or a nuke is shot down),
 * and a shaded mushroom cloud that climbs from every nuclear detonation.
 * Client-side only: driven by the units the renderer already receives.
 */

import type { DeadUnitFx, UnitState } from "../../types";
import {
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV_WARHEAD,
  UT_SAM_MISSILE,
} from "../../types";
import { createProgram } from "../utils/GlUtils";

import fragSrc from "../shaders/fx3d/fx3d.frag.glsl?raw";
import vertSrc from "../shaders/fx3d/fx3d.vert.glsl?raw";

const KIND_TRAIL = 0;
const KIND_BURST = 1;
const KIND_MUSHROOM = 2;
const FLOATS = 8;

/** How long each effect lives, ms. */
const LIFE_MS = [1700, 1200, 8200] as const;

/** Mushroom cloud size (tiles) per nuke; null = no cloud. */
export function mushroomSize(unitType: string): number | null {
  switch (unitType) {
    case UT_ATOM_BOMB:
      return 24;
    case UT_HYDROGEN_BOMB:
      return 42;
    case UT_MIRV_WARHEAD:
      return 11;
    default:
      return null;
  }
}

const NUKES = new Set<string>([
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV_WARHEAD,
]);

interface Fx {
  kind: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  born: number;
  size: number;
  seed: number;
}

export class Fx3DPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private data = new Float32Array(256 * FLOATS);
  private fx: Fx[] = [];
  /** Last position of each SAM missile in flight, by id. */
  private samLast = new Map<number, { x: number; y: number }>();
  private readonly t0 = performance.now();
  private uCamera: WebGLUniformLocation | null;
  private uNow: WebGLUniformLocation | null;

  constructor(
    private gl: WebGL2RenderingContext,
    private mapW: number,
  ) {
    this.program = createProgram(gl, vertSrc, fragSrc, "Fx3DPass");
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uNow = gl.getUniformLocation(this.program, "uNow");
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.instBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, FLOATS * 4, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  private now(): number {
    return performance.now() - this.t0;
  }

  /** Each tick: extend the smoke trail of every SAM missile in flight. */
  updateUnits(units: Map<number, UnitState>): void {
    const now = this.now();
    const seen = new Set<number>();
    for (const u of units.values()) {
      if (u.unitType !== UT_SAM_MISSILE || !u.isActive) continue;
      seen.add(u.id);
      const x = u.pos % this.mapW;
      const y = (u.pos - x) / this.mapW;
      const last = this.samLast.get(u.id);
      if (last && (last.x !== x || last.y !== y)) {
        this.fx.push({
          kind: KIND_TRAIL,
          x0: last.x,
          y0: last.y,
          x1: x,
          y1: y,
          born: now,
          size: 1.1,
          seed: (u.id % 97) / 97,
        });
      }
      this.samLast.set(u.id, { x, y });
    }
    for (const id of this.samLast.keys()) {
      if (!seen.has(id)) this.samLast.delete(id);
    }
  }

  /** Bursts where SAMs hit and nukes fall short; clouds where nukes land. */
  applyDeadUnits(dead: DeadUnitFx[], msPerTick: number): void {
    const now = this.now();
    for (const d of dead) {
      const born = now - (d.tickAge ?? 0) * msPerTick;
      if (now - born > LIFE_MS[KIND_MUSHROOM]) continue;
      const x = d.pos % this.mapW;
      const y = (d.pos - x) / this.mapW;
      const seed = ((d.pos * 2654435761) >>> 0) / 4294967296;
      const cloud = mushroomSize(d.unitType);
      if (cloud !== null && d.reachedTarget) {
        this.fx.push({
          kind: KIND_MUSHROOM,
          x0: x,
          y0: y,
          x1: 0,
          y1: 0,
          born,
          size: cloud,
          seed,
        });
      } else if (d.unitType === UT_SAM_MISSILE || NUKES.has(d.unitType)) {
        // A SAM missile dies where it meets its target; a nuke that didn't
        // reach its target was shot down.
        const size = NUKES.has(d.unitType) ? 7 : 4.5;
        this.fx.push({
          kind: KIND_BURST,
          x0: x,
          y0: y,
          x1: 0,
          y1: 0,
          born,
          size,
          seed,
        });
      }
    }
  }

  draw(cameraMatrix: Float32Array): void {
    const now = this.now();
    this.fx = this.fx.filter((f) => now - f.born < LIFE_MS[f.kind]);
    if (this.fx.length === 0) return;
    // Trails first, then bursts, then clouds on top.
    this.fx.sort((a, b) => a.kind - b.kind || a.y0 - b.y0);
    if (this.data.length < this.fx.length * FLOATS) {
      this.data = new Float32Array(this.fx.length * FLOATS * 2);
    }
    let o = 0;
    for (const f of this.fx) {
      this.data[o++] = f.x0;
      this.data[o++] = f.y0;
      this.data[o++] = f.x1;
      this.data[o++] = f.y1;
      this.data[o++] = f.kind;
      this.data[o++] = f.born;
      this.data[o++] = f.size;
      this.data[o++] = f.seed;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, o), gl.DYNAMIC_DRAW);
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uNow, now);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.fx.length);
    gl.bindVertexArray(null);
  }

  /** Live effects (for tests). */
  get count(): number {
    return this.fx.length;
  }

  clear(): void {
    this.fx = [];
    this.samLast.clear();
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.instBuf);
  }
}
