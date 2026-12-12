/**
 * BuiltLandPass — SovNation: the ground around structures. Towns (cities,
 * ports, factories) lay streets and blocks, farms and crop sites lay
 * fields, airports a runway; each spreads out with a gold ring when it is
 * placed. Drawn on the owner's land only, under the borders.
 */

import type { UnitState } from "../../types";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import fragSrc from "../shaders/built-land/built-land.frag.glsl?raw";
import vertSrc from "../shaders/built-land/built-land.vert.glsl?raw";

const KIND_TOWN = 0;
const KIND_FIELDS = 1;
const KIND_AIRPORT = 2;

/** Footprint kind and radius (tiles) for a structure, or null for none. */
export function builtLandFootprint(
  unitType: string,
  level: number,
): { kind: number; radius: number } | null {
  const lv = Math.max(1, level);
  switch (unitType) {
    // Radii reach well past the structure's icon, which covers about
    // eight tiles across at close zoom.
    case "City":
      return { kind: KIND_TOWN, radius: Math.min(18, 7 + lv * 2) };
    case "Port":
    case "Factory":
      return { kind: KIND_TOWN, radius: Math.min(12, 6 + lv) };
    case "Farm":
      return { kind: KIND_FIELDS, radius: Math.min(16, 7 + lv * 2) };
    case "Grain Fields":
    case "Plantation":
      return { kind: KIND_FIELDS, radius: 9 };
    case "Airport":
      return { kind: KIND_AIRPORT, radius: 12 };
    default:
      return null;
  }
}

const FLOATS = 6;
/** Birth time given to what was already there when the game loaded. */
const LONG_AGO = -1e7;

export class BuiltLandPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private data = new Float32Array(0);
  private count = 0;
  private born = new Map<number, number>();
  private synced = false;
  private readonly t0 = performance.now();
  private uCamera: WebGLUniformLocation | null;
  private uTiles: WebGLUniformLocation | null;
  private uNow: WebGLUniformLocation | null;

  constructor(
    private gl: WebGL2RenderingContext,
    private tileTex: WebGLTexture,
  ) {
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(fragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "BuiltLandPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uTiles = gl.getUniformLocation(this.program, "uTiles");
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
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, FLOATS * 4, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  private now(): number {
    return performance.now() - this.t0;
  }

  /** The structures as they stand; new ones since the last call burst in. */
  update(units: Map<number, UnitState>, mapW: number): void {
    const now = this.now();
    const sites: number[] = [];
    const seen = new Set<number>();
    for (const u of units.values()) {
      if (!u.isActive) continue;
      const fp = builtLandFootprint(u.unitType, u.level);
      if (fp === null) continue;
      seen.add(u.id);
      let born = this.born.get(u.id);
      if (born === undefined) {
        born = this.synced ? now : LONG_AGO;
        this.born.set(u.id, born);
      }
      const x = u.pos % mapW;
      const y = (u.pos - x) / mapW;
      sites.push(x, y, fp.radius, fp.kind, u.ownerID, born);
    }
    for (const id of this.born.keys()) {
      if (!seen.has(id)) this.born.delete(id);
    }
    this.synced = true;
    this.count = sites.length / FLOATS;
    if (this.data.length < sites.length) {
      this.data = new Float32Array(
        Math.max(sites.length, this.data.length * 2),
      );
    }
    this.data.set(sites);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.data.subarray(0, sites.length),
      gl.DYNAMIC_DRAW,
    );
  }

  draw(cameraMatrix: Float32Array): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uNow, this.now());
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(this.uTiles, 0);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteBuffer(this.instBuf);
  }
}
