/**
 * RisingPass — a guerrilla: the colour of those who lost some land comes back
 * up through the invader's, from its hideouts on, and thickens until they
 * have it again. Nothing is drawn while nobody rises.
 */

import { AreaQuad, meets } from "../influence/AreaQuad";
import {
  type Area,
  type InfluenceBoard,
  isClose,
} from "../influence/InfluenceBoard";
import { spreadAt } from "../influence/rising";
import landVertSrc from "../shaders/influence/land.vert.glsl?raw";
import risingFragSrc from "../shaders/influence/rising.frag.glsl?raw";
import { effectPixel } from "../utils/EffectPixel";
import {
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

/** How strong the colour is, on land that concerns the player or not. */
const STRENGTH = [0.84, 0.66] as const;

export class RisingPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: AreaQuad;
  /** When each tile goes over, by influence. */
  private readonly orders = new Map<
    number,
    { tex: WebGLTexture; order: Uint8Array }
  >();
  private calm = false;
  private me = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly paletteTex: WebGLTexture,
    private readonly board: InfluenceBoard,
  ) {
    this.program = createProgram(
      gl,
      landVertSrc,
      shaderSrc(risingFragSrc, { ...TILE_DEFINES }),
      "RisingPass",
    );
    this.uniforms = uniformsOf(gl, this.program);
    this.quad = new AreaQuad(gl);
  }

  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  setLocalPlayer(smallID: number): void {
    this.me = smallID;
  }

  /** The influences changed. */
  update(): void {
    const { gl } = this;
    const left = new Set(this.orders.keys());
    for (const { visual, rising } of this.board.all) {
      if (rising === null) continue;
      left.delete(visual.id);
      const known = this.orders.get(visual.id);
      if (known?.order === rising.order) continue;
      if (known !== undefined) gl.deleteTexture(known.tex);
      const { minX, minY, maxX, maxY } = rising.area;
      gl.activeTexture(gl.TEXTURE0);
      const tex = createTexture2D(gl, {
        width: maxX - minX,
        height: maxY - minY,
        internalFormat: gl.R8,
        format: gl.RED,
        type: gl.UNSIGNED_BYTE,
        data: rising.order,
      });
      this.orders.set(visual.id, { tex, order: rising.order });
    }
    for (const id of left) {
      gl.deleteTexture(this.orders.get(id)!.tex);
      this.orders.delete(id);
    }
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  draw(camera: Float32Array, zoom: number, view: Area, now: number): void {
    if (this.orders.size === 0) return;
    const { gl, uniforms: u } = this;
    let ready = false;
    for (const s of this.board.shown("guerrilla", now)) {
      const order = this.orders.get(s.visual.id)?.tex;
      if (order === undefined || s.rising === null) continue;
      const { area } = s.rising;
      if (!meets(area, view)) continue;
      const { spread, left } = spreadAt(s.visual, s.from, s.to, now);
      if (left === 0) continue;
      if (!ready) {
        ready = true;
        gl.useProgram(this.program);
        gl.uniformMatrix3fv(u("uCamera"), false, camera);
        gl.uniform1f(u("uPixel"), effectPixel(zoom));
        gl.uniform1f(u("uBeat"), this.calm ? -1 : now % 1000);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
        gl.uniform1i(u("uTiles"), 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
        gl.uniform1i(u("uPalette"), 1);
        gl.activeTexture(gl.TEXTURE2);
        gl.uniform1i(u("uOrder"), 2);
      }
      gl.bindTexture(gl.TEXTURE_2D, order);
      gl.uniform2f(u("uFrom"), area.minX, area.minY);
      gl.uniform1ui(u("uTarget"), s.visual.target);
      gl.uniform1ui(u("uOther"), s.visual.other);
      gl.uniform1f(u("uSpread"), spread);
      gl.uniform1f(u("uLeft"), left);
      const over = s.visual.endedTick !== null && now >= s.to;
      gl.uniform1f(u("uAfter"), over ? now - s.to : -1);
      gl.uniform1f(u("uStrength"), STRENGTH[isClose(s, this.me) ? 0 : 1]);
      this.quad.draw(u, area);
    }
  }

  dispose(): void {
    for (const { tex } of this.orders.values()) this.gl.deleteTexture(tex);
    this.gl.deleteProgram(this.program);
    this.quad.dispose();
  }
}
