/**
 * CoastalWallPass — SovNation coastal batteries: the rampart drawn along
 * the owner's shore inside each battery's zone, and the zone's dashed edge.
 * The rampart is drawn on the squares of the zone that hold a shore, the edge
 * on a thin ring: a zone is mostly open sea and inland, and zones overlap.
 */

import type { CoastalBatteryVisual } from "../../types";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";
import { SHORE_SQUARE, type TerrainPass } from "./TerrainPass";

import ringFragSrc from "../shaders/coastal-wall/coastal-ring.frag.glsl?raw";
import ringVertSrc from "../shaders/coastal-wall/coastal-ring.vert.glsl?raw";
import fragSrc from "../shaders/coastal-wall/coastal-wall.frag.glsl?raw";
import vertSrc from "../shaders/coastal-wall/coastal-wall.vert.glsl?raw";

const RING_DEFINES = { RING_SEGMENTS: 96, RING_HALF_WIDTH: 0.35 };

/** The squares over a battery's zone: the first, and how many each way. */
export function squaresOver(
  battery: Pick<CoastalBatteryVisual, "x" | "y" | "radius">,
  mapW: number,
  mapH: number,
): { x: number; y: number; cols: number; rows: number } {
  const first = (at: number) =>
    Math.max(0, Math.floor((at - battery.radius) / SHORE_SQUARE));
  const last = (at: number, size: number) =>
    Math.floor(Math.min(size - 1, at + battery.radius + 1) / SHORE_SQUARE);
  const x = first(battery.x);
  const y = first(battery.y);
  return {
    x,
    y,
    cols: last(battery.x, mapW) - x + 1,
    rows: last(battery.y, mapH) - y + 1,
  };
}

/** Whether a battery's zone shows on screen, for a world → clip matrix. */
export function zoneInView(
  battery: Pick<CoastalBatteryVisual, "x" | "y" | "radius">,
  camera: Float32Array,
): boolean {
  const reach = battery.radius + 2;
  const x = camera[0] * battery.x + camera[6];
  const y = camera[4] * battery.y + camera[7];
  return (
    Math.abs(x) <= 1 + reach * Math.abs(camera[0]) &&
    Math.abs(y) <= 1 + reach * Math.abs(camera[4])
  );
}

export class CoastalWallPass {
  private program: WebGLProgram;
  private ringProgram: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  /** The ring's corners come from gl_VertexID: no buffer. */
  private ringVao: WebGLVertexArrayObject;
  private batteries: readonly CoastalBatteryVisual[] = [];
  /** When each battery's wall was first drawn, by id, for its rise. */
  private firstSeen = new Map<number, number>();
  private u: Record<string, WebGLUniformLocation | null> = {};
  private ring: Record<string, WebGLUniformLocation | null> = {};

  constructor(
    private gl: WebGL2RenderingContext,
    private terrain: Pick<TerrainPass, "texture" | "shores" | "shoreSquares">,
    private tileTex: WebGLTexture,
    /** BorderComputePass's: which banks are of a country's own rivers. */
    private borderTex: WebGLTexture,
    private mapW: number,
    private mapH: number,
  ) {
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, { SHORE_SQUARE }),
      shaderSrc(fragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "CoastalWallPass",
    );
    for (const name of [
      "uCamera",
      "uBattery",
      "uGrid",
      "uTerrain",
      "uTiles",
      "uShores",
      "uShoreSquares",
      "uBorders",
      "uOwner",
      "uColor",
      "uAge",
    ]) {
      this.u[name] = gl.getUniformLocation(this.program, name);
    }
    this.ringProgram = createProgram(
      gl,
      shaderSrc(ringVertSrc, RING_DEFINES),
      shaderSrc(ringFragSrc, RING_DEFINES),
      "CoastalWallPass.ring",
    );
    for (const name of ["uCamera", "uBattery", "uColor"]) {
      this.ring[name] = gl.getUniformLocation(this.ringProgram, name);
    }
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const buf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.ringVao = gl.createVertexArray()!;
  }

  setBatteries(batteries: readonly CoastalBatteryVisual[]): void {
    this.batteries = batteries;
    const now = performance.now();
    const ids = new Set(batteries.map((b) => b.id));
    for (const b of batteries) {
      if (!this.firstSeen.has(b.id)) this.firstSeen.set(b.id, now);
    }
    for (const id of this.firstSeen.keys()) {
      if (!ids.has(id)) this.firstSeen.delete(id);
    }
  }

  draw(cameraMatrix: Float32Array): void {
    const shown = this.batteries.filter((b) => zoneInView(b, cameraMatrix));
    if (shown.length === 0) return;
    const gl = this.gl;
    const now = performance.now();
    gl.useProgram(this.ringProgram);
    gl.uniformMatrix3fv(this.ring.uCamera, false, cameraMatrix);
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.u.uCamera, false, cameraMatrix);
    const textures = [
      [this.u.uTerrain, this.terrain.texture()],
      [this.u.uTiles, this.tileTex],
      [this.u.uShores, this.terrain.shores()],
      [this.u.uShoreSquares, this.terrain.shoreSquares()],
      [this.u.uBorders, this.borderTex],
    ] as const;
    textures.forEach(([uniform, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uniform, unit);
    });
    // One battery after the other: a zone's edge shows over the older walls.
    for (const b of shown) {
      this.drawRing(b);
      this.drawWall(b, now);
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  private drawRing(b: CoastalBatteryVisual): void {
    const gl = this.gl;
    gl.useProgram(this.ringProgram);
    gl.uniform3f(this.ring.uBattery, b.x, b.y, b.radius);
    gl.uniform3f(this.ring.uColor, b.color[0], b.color[1], b.color[2]);
    gl.bindVertexArray(this.ringVao);
    const corners = (RING_DEFINES.RING_SEGMENTS + 1) * 2;
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, corners);
  }

  private drawWall(b: CoastalBatteryVisual, now: number): void {
    const gl = this.gl;
    const { x, y, cols, rows } = squaresOver(b, this.mapW, this.mapH);
    const since = this.firstSeen.get(b.id) ?? now;
    gl.useProgram(this.program);
    gl.uniform3f(this.u.uBattery, b.x, b.y, b.radius);
    gl.uniform3i(this.u.uGrid, x, y, cols);
    gl.uniform1ui(this.u.uOwner, b.owner);
    gl.uniform3f(this.u.uColor, b.color[0], b.color[1], b.color[2]);
    gl.uniform1f(this.u.uAge, (now - since) / 1000);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, cols * rows);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteProgram(this.ringProgram);
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteVertexArray(this.ringVao);
  }
}
