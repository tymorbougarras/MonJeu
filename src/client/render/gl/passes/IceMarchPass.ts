/**
 * IceMarchPass — the armies that cross a frozen sea or a dry river on foot
 * (effects/iceMarch.ts), under the borders and the names. Nothing is drawn,
 * nor worked out, while nobody crosses.
 */

import { CLIMATE_CELL } from "@sovnation/engine-lib/game/Seasons";
import {
  areaOf,
  type Crossing,
  type CrossingNews,
  halfWidth,
  IceMarches,
  TRACKS_LAST,
  walked,
} from "../effects/iceMarch";
import { AreaQuad, meets } from "../influence/AreaQuad";
import type { Area } from "../influence/InfluenceBoard";
import { getPaletteSize } from "../utils/ColorUtils";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc, uniformsOf } from "../utils/GlUtils";
import { type Daylight, lightAt } from "../utils/SunPosition";
import { TILE_DEFINES } from "../utils/TileCodec";

import marchFragSrc from "../shaders/ice-march/march.frag.glsl?raw";
import landVertSrc from "../shaders/influence/land.vert.glsl?raw";

/** CSS pixels a tile: nothing under the first, all of it from the second. */
const SHOWS = 1.7;
const WHOLE = 2.6;
/** Pictures a second. */
const STEPS = 12;

export class IceMarchPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private readonly quad: AreaQuad;
  private readonly marches: IceMarches;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly tileTex: WebGLTexture,
    private readonly paletteTex: WebGLTexture,
    /** Where the ice is broken, null before any is (BrokenIce). */
    private readonly brokenIce: () => WebGLTexture | null,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.program = createProgram(
      gl,
      landVertSrc,
      shaderSrc(marchFragSrc, {
        PALETTE_SIZE: getPaletteSize(),
        CELL: CLIMATE_CELL,
        OWNER_MASK: TILE_DEFINES.OWNER_MASK,
      }),
      "IceMarchPass",
    );
    this.uniforms = uniformsOf(gl, this.program);
    this.quad = new AreaQuad(gl);
    this.marches = new IceMarches(mapW);
  }

  /** Returns the crossing whose ice has just broken, if this says so. */
  tell(news: CrossingNews, now: number): Crossing | null {
    return this.marches.tell(news, now);
  }

  /** `now`: seconds of the game. `view`: what is on screen, tiles. */
  draw(
    camera: Float32Array,
    zoom: number,
    view: Area,
    now: number,
    light: Daylight,
  ): void {
    if (this.marches.empty) return;
    const crossings = this.marches.shown(now);
    if (zoom < SHOWS) return;
    const { gl, uniforms: u } = this;
    const time = Math.floor(now * STEPS) / STEPS;
    let ready = false;
    for (const c of crossings) {
      const area = areaOf(c);
      if (!meets(area, view)) continue;
      if (!ready) {
        ready = true;
        this.begin(camera, zoom);
      }
      const { head, shut } = walked(c, Math.max(time, c.openAt));
      const since = c.shutAt === null ? 0 : Math.max(0, time - c.shutAt);
      gl.uniform1f(u("uOwner"), c.owner);
      gl.uniform2f(u("uFrom"), c.x, c.y);
      gl.uniform2f(u("uWay"), c.wayX, c.wayY);
      gl.uniform1f(u("uLong"), c.long);
      gl.uniform1f(u("uHead"), head);
      gl.uniform1f(u("uShut"), shut ?? -1);
      gl.uniform1f(u("uSince"), since);
      gl.uniform1i(u("uBroke"), c.broke ? 1 : 0);
      gl.uniform1f(u("uWide"), halfWidth(c));
      gl.uniform1f(u("uCrowd"), c.crowd);
      gl.uniform1f(u("uLeft"), 1 - since / TRACKS_LAST);
      gl.uniform1i(u("uSeed"), c.seed);
      const x = (c.x + (c.wayX * c.long) / 2) / this.mapW;
      const y = (c.y + (c.wayY * c.long) / 2) / this.mapH;
      gl.uniform1f(u("uDay"), lightAt(light, x, y));
      this.quad.draw(u, area);
    }
  }

  private begin(camera: Float32Array, zoom: number): void {
    const { gl, uniforms: u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, camera);
    gl.uniform1f(u("uPixel"), effectPixel(zoom));
    gl.uniform1f(u("uSeen"), Math.min(1, (zoom - SHOWS) / (WHOLE - SHOWS)));
    const broken = this.brokenIce();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, broken);
    gl.uniform1i(u("uBroken"), 1);
    gl.uniform1i(u("uCracked"), broken === null ? 0 : 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.uniform1i(u("uTiles"), 2);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.uniform1i(u("uPalette"), 0);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.quad.dispose();
  }
}
