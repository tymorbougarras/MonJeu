/**
 * CoastalWallPass — SovNation coastal batteries: the rampart drawn along
 * the owner's shore inside each battery's zone, and the zone's dashed edge.
 * One quad per battery; the shader finds the shore from the terrain texture
 * and the owner from the tile texture.
 */

import type { CoastalBatteryVisual } from "../../types";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import fragSrc from "../shaders/coastal-wall/coastal-wall.frag.glsl?raw";
import vertSrc from "../shaders/coastal-wall/coastal-wall.vert.glsl?raw";

export class CoastalWallPass {
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private batteries: readonly CoastalBatteryVisual[] = [];
  /** When each battery's wall was first drawn, by id, for its rise. */
  private firstSeen = new Map<number, number>();
  private u: Record<string, WebGLUniformLocation | null> = {};

  constructor(
    private gl: WebGL2RenderingContext,
    private terrainTex: () => WebGLTexture,
    /** TerrainPass.relief */
    private reliefTex: () => WebGLTexture,
    private tileTex: WebGLTexture,
  ) {
    this.program = createProgram(
      gl,
      vertSrc,
      shaderSrc(fragSrc, { OWNER_MASK: TILE_DEFINES.OWNER_MASK }),
      "CoastalWallPass",
    );
    for (const name of [
      "uCamera",
      "uBattery",
      "uTerrain",
      "uTiles",
      "uRelief",
      "uOwner",
      "uColor",
      "uTime",
      "uAge",
    ]) {
      this.u[name] = gl.getUniformLocation(this.program, name);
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
    if (this.batteries.length === 0) return;
    const gl = this.gl;
    const now = performance.now();
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.u.uCamera, false, cameraMatrix);
    gl.uniform1f(this.u.uTime, now / 1000);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex());
    gl.uniform1i(this.u.uTerrain, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(this.u.uTiles, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.reliefTex());
    gl.uniform1i(this.u.uRelief, 2);
    gl.bindVertexArray(this.vao);
    for (const b of this.batteries) {
      gl.uniform3f(this.u.uBattery, b.x, b.y, b.radius);
      gl.uniform1ui(this.u.uOwner, b.owner);
      gl.uniform3f(this.u.uColor, b.color[0], b.color[1], b.color[2]);
      const since = this.firstSeen.get(b.id) ?? now;
      gl.uniform1f(this.u.uAge, (now - since) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
