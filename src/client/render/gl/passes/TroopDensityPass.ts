/**
 * TroopDensityPass — SovNation: troops drawn as density on the land. Darker
 * pixels, and more of them, where a country keeps more troops: its armies,
 * and its unassigned troops gathered around its cities, farms and capital.
 * Drawn on each blob owner's own land only, over the territory fill.
 */

import { createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import fragSrc from "../shaders/troop-density/troop-density.frag.glsl?raw";
import vertSrc from "../shaders/troop-density/troop-density.vert.glsl?raw";

/** One blob: x, y (tile), radius (tiles), strength (0..1), owner small id. */
export const DENSITY_FLOATS = 5;

export class TroopDensityPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private instBuf: WebGLBuffer;
  private count = 0;
  private uCamera: WebGLUniformLocation | null;
  private uTiles: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private readonly t0 = performance.now();

  constructor(
    private gl: WebGL2RenderingContext,
    private tileTex: WebGLTexture,
  ) {
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(fragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "TroopDensityPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera");
    this.uTiles = gl.getUniformLocation(this.program, "uTiles");
    this.uTime = gl.getUniformLocation(this.program, "uTime");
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
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, DENSITY_FLOATS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, DENSITY_FLOATS * 4, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);
  }

  /** The blobs, DENSITY_FLOATS floats each. */
  setBlobs(blobs: Float32Array): void {
    this.count = Math.floor(blobs.length / DENSITY_FLOATS);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, blobs, gl.DYNAMIC_DRAW);
  }

  draw(cameraMatrix: Float32Array): void {
    if (this.count === 0) return;
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uTime, (performance.now() - this.t0) / 1000);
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

/** A blob's radius (tiles) for a number of troops. */
export function densityRadius(troops: number): number {
  return Math.min(70, Math.max(5, 5 + Math.sqrt(Math.max(0, troops)) / 12));
}

/** A blob's peak strength (0..1): troops per tile of its area, scaled. */
export function densityStrength(troops: number, radius: number): number {
  const perTile = troops / (Math.PI * radius * radius);
  return Math.min(1, perTile / 35);
}
