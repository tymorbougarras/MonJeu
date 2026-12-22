/**
 * BountyPass — a price on a country's head: gold runs along its border, once
 * right round as it is set, then a short stretch now and then. Nothing is
 * drawn the rest of the time.
 */

import { AreaQuad, meets } from "../influence/AreaQuad";
import { type Glint, glintsOf, goldLaid } from "../influence/glints";
import {
  type Area,
  type InfluenceBoard,
  isConcern,
} from "../influence/InfluenceBoard";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import { TILE_DEFINES } from "../utils/TileCodec";

import glintFragSrc from "../shaders/influence/glint.frag.glsl?raw";
import landVertSrc from "../shaders/influence/land.vert.glsl?raw";

/** How bright it is when it is nobody's business here. */
const OTHERS = 0.86;

export class BountyPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: AreaQuad;
  private calm = false;
  private me = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly borderTex: WebGLTexture,
    private readonly board: InfluenceBoard,
  ) {
    this.program = createProgram(
      gl,
      landVertSrc,
      shaderSrc(glintFragSrc, { ...TILE_DEFINES }),
      "BountyPass",
    );
    this.uniforms = uniformsOf(gl, this.program);
    this.quad = new AreaQuad(gl);
  }

  /** Nothing runs ("Réduire les animations"): the line lights up once. */
  setCalm(calm: boolean): void {
    this.calm = calm;
  }

  /** The player's small id, 0 when nobody plays. */
  setLocalPlayer(smallID: number): void {
    this.me = smallID;
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  draw(camera: Float32Array, zoom: number, view: Area, now: number): void {
    const { gl, uniforms: u } = this;
    let ready = false;
    for (const s of this.board.shown("bounty", now)) {
      if (!meets(s.area, view)) continue;
      const ours = isConcern(s.visual, this.me);
      const laid = goldLaid(s, now);
      const glints = this.calm ? [] : glintsOf(s, now, ours);
      if (laid.left === 0 && glints.length === 0) continue;
      if (!ready) {
        ready = true;
        gl.useProgram(this.program);
        gl.uniformMatrix3fv(u("uCamera"), false, camera);
        gl.uniform1f(u("uPixel"), effectPixel(zoom));
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
        gl.uniform1i(u("uTiles"), 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.borderTex);
        gl.uniform1i(u("uBorders"), 1);
        gl.uniform1f(u("uTwinkle"), this.calm ? -1 : now % 1000);
      }
      gl.uniform1ui(u("uTarget"), s.visual.target);
      gl.uniform2f(u("uHeart"), s.x, s.y);
      gl.uniform2f(u("uLaid"), this.calm ? 4 : laid.round, laid.left);
      gl.uniform3fv(u("uHeads"), heads(glints, ours ? 1 : OTHERS));
      this.quad.draw(u, s.area);
    }
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.quad.dispose();
  }
}

function heads(glints: readonly Glint[], strength: number): Float32Array {
  const out = new Float32Array(6);
  glints.slice(0, 2).forEach(({ angle, way, light }, i) => {
    out.set([angle, way, light * strength], i * 3);
  });
  return out;
}
