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

/**
 * How a country's troops are scaled into density. Everything is relative to
 * the country itself: its size and the most troops it can hold. Spread
 * evenly, a full country reads light; an army holding half of it reads as a
 * dark, compact mass; land with no troops near it stays bare.
 */
export interface DensityScale {
  maxTroops: number;
  tiles: number;
}

/** A blob's radius (tiles): compact, growing with its share of the troops. */
export function densityRadius(troops: number, scale: DensityScale): number {
  const share = Math.max(0, troops) / Math.max(1, scale.maxTroops);
  const span = Math.sqrt(Math.max(1, scale.tiles));
  return Math.min(60, Math.max(4, span * (0.12 + 0.35 * Math.sqrt(share))));
}

/**
 * A blob's peak strength (0..1): its troops per tile against the country's
 * average when full. 2.5 times the average is the darkest.
 */
export function densityStrength(
  troops: number,
  radius: number,
  scale: DensityScale,
): number {
  const perTile = (Math.max(0, troops) * 2.2) / (Math.PI * radius * radius);
  const average = Math.max(1, scale.maxTroops) / Math.max(1, scale.tiles);
  return Math.min(1, perTile / (average * 2.5));
}
