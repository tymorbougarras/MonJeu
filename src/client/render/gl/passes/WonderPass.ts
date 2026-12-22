/**
 * WonderPass — the medals of the wonders of the world. From afar each wonder
 * is a small coin over its place: worn silver while it pays nobody, a ring in the
 * colours of the country that has its land filling up as the two minutes go
 * by, then gold. Up close the monument stands there itself (places/
 * Landmarks.ts); the coin shows only above one that is being won.
 *
 * One draw call of thirteen small quads.
 */

import { WONDER_HOLD_TICKS, WONDERS } from "@sovnation/engine-lib/game/Wonders";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { WonderVisual } from "../../types";
import { footOf, heightOf } from "../places/Landmarks";
import { getPaletteSize } from "../utils/ColorUtils";
import { displayDpr } from "../utils/Dpr";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";

import fragSrc from "../shaders/wonder/wonder.frag.glsl?raw";
import vertSrc from "../shaders/wonder/wonder.vert.glsl?raw";

/** Medal pixels across the quad, with room for the rays. */
const SIDE = 72;
const FLOATS = 8;
/** What was so before the game was opened: no fanfare. */
const LONG_SINCE = -1000;
const NEVER = 1e9;

export class WonderPass {
  private readonly program: WebGLProgram;
  private readonly at: (name: string) => WebGLUniformLocation | null;
  private readonly vao: WebGLVertexArrayObject;
  private readonly quad: WebGLBuffer;
  private readonly buf: WebGLBuffer;
  private readonly medals: WebGLTexture;
  private readonly start = performance.now();
  private count = 0;
  private ready = false;
  private shine = true;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly paletteTex: WebGLTexture,
  ) {
    const defines = {
      SIDE,
      HOLD: WONDER_HOLD_TICKS,
      PALETTE_SIZE: getPaletteSize(),
    };
    this.program = createProgram(
      gl,
      shaderSrc(vertSrc, defines),
      shaderSrc(fragSrc, defines),
      "WonderPass",
    );
    this.at = uniformsOf(gl, this.program);
    this.vao = gl.createVertexArray()!;
    this.quad = gl.createBuffer()!;
    this.buf = gl.createBuffer()!;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);
    this.medals = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(4),
    });
    void this.load();
  }

  private async load(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = assetUrl("atlases/wonder-medals.png");
    await img.decode();
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.medals);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.ready = true;
  }

  /** Without the gleams that come back again and again. */
  setShine(on: boolean): void {
    this.shine = on;
  }

  /** The wonders of this map, with who has each. */
  setWonders(wonders: readonly WonderVisual[]): void {
    const { gl } = this;
    const data = new Float32Array(WONDERS.length * FLOATS);
    // Northernmost first: where two coins touch, the nearer one is on top.
    const inOrder = [...wonders].sort((a, b) => a.y - b.y);
    inOrder.forEach((w, i) => {
      const foot = footOf(w);
      const high = heightOf(w.wonder);
      const when = (ms: number) =>
        ms === 0 ? LONG_SINCE : (ms - this.start) / 1000;
      data.set(
        [
          foot.x,
          foot.y - Math.min(high, 9) / 2,
          foot.y - high,
          w.wonder,
          w.owner,
          w.since,
          when(w.takenAt),
          w.held ? when(w.heldAt) : NEVER,
        ],
        i * FLOATS,
      );
    });
    this.count = inOrder.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  }

  /** `zoom`: screen pixels a tile; `tick`: of the game, smooth. */
  draw(camera: Float32Array, zoom: number, tick: number): void {
    if (!this.ready || this.count === 0) return;
    const { gl, at } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(at("uCamera"), false, camera);
    gl.uniform1f(at("uZoom"), zoom);
    gl.uniform1f(at("uDpr"), displayDpr());
    gl.uniform1f(at("uNow"), (performance.now() - this.start) / 1000);
    gl.uniform1f(at("uTick"), tick);
    gl.uniform1i(at("uShine"), this.shine ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.medals);
    gl.uniform1i(at("uMedals"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.uniform1i(at("uPalette"), 1);
    gl.bindVertexArray(this.vao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.count);
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    gl.deleteBuffer(this.quad);
    gl.deleteBuffer(this.buf);
    gl.deleteTexture(this.medals);
  }
}
