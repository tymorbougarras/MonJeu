/**
 * InfluencePass — what the influences do to the land itself: today a country
 * whose power is cut. One quad a country, over its land only, and none when
 * nobody is under any.
 */

import { withRamps } from "../effects/ramp";
import {
  type Area,
  type InfluenceBoard,
  isConcern,
  withInfluence,
} from "../influence/InfluenceBoard";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import type { Daylight } from "../utils/SunPosition";
import { TILE_DEFINES } from "../utils/TileCodec";

import landFragSrc from "../shaders/influence/land.frag.glsl?raw";
import landVertSrc from "../shaders/influence/land.vert.glsl?raw";

export class InfluencePass {
  private readonly land: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private calm = false;
  private me = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly board: InfluenceBoard,
  ) {
    this.land = createProgram(
      gl,
      landVertSrc,
      shaderSrc(withInfluence(withRamps(landFragSrc)), { ...TILE_DEFINES }),
      "InfluencePass.land",
    );
    this.uniforms = uniformsOf(gl, this.land);
    this.vao = gl.createVertexArray()!;
    this.quad = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Without a flicker ("Réduire les animations"). */
  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  /** The player's small id, 0 when nobody plays. */
  setLocalPlayer(smallID: number): void {
    this.me = smallID;
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  drawLand(
    camera: Float32Array,
    zoom: number,
    view: Area,
    now: number,
    { sun, ambient, night }: Daylight,
  ): void {
    const cut = this.board
      .shown("cyberattack", now)
      .filter(({ area }) => meets(area, view));
    if (cut.length === 0) return;
    const { gl, uniforms: u } = this;
    gl.useProgram(this.land);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uPixel"), effectPixel(zoom));
    gl.uniform1f(u("uCalm"), this.calm ? 1 : 0);
    gl.uniform2f(u("uMapSize"), this.mapW, this.mapH);
    gl.uniform1i(u("uSunMode"), sun.mode === "sun" ? 1 : 0);
    if (sun.mode === "sun") {
      gl.uniform2f(u("uSun"), sun.longitude, sun.declination);
    }
    gl.uniform1f(u("uAmbient"), ambient);
    gl.uniform1f(u("uNightAmbient"), night);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(u("uTiles"), 0);
    this.board.use(u, 1, now);
    gl.bindVertexArray(this.vao);
    for (const { visual, area } of cut) {
      gl.uniform1ui(u("uTarget"), visual.target);
      gl.uniform1f(u("uConcern"), isConcern(visual, this.me) ? 1 : 0);
      gl.uniform4f(u("uArea"), area.minX, area.minY, area.maxX, area.maxY);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.land);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
  }
}

function meets(a: Area, b: Area): boolean {
  return (
    a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY
  );
}
