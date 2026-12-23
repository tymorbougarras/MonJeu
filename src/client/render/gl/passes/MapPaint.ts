/**
 * MapPaint — the world as a painting, one texel to a tile (paint.frag.glsl):
 * the land, its relief and the sea floor are worked out once, and again only
 * where the land changes or a bomb falls. What is drawn each frame
 * (TerrainPass) reads it and adds what moves.
 *
 * Before that comes how high each place stands (hard.frag.glsl, then
 * lift.frag.glsl), at half the size: mountains are painted standing up. None
 * of it costs anything once painted.
 */

import type { TerrainRect } from "../../types";
import renderDefaults from "../render-settings.json";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import hardFragSrc from "../shaders/terrain/hard.frag.glsl?raw";
import liftFragSrc from "../shaders/terrain/lift.frag.glsl?raw";
import paintFragSrc from "../shaders/terrain/paint.frag.glsl?raw";
import type { TerrainColorOverrides } from "../utils/ColorUtils";
import { hexToRgb } from "../utils/ColorUtils";
import {
  createFullscreenQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { watersOf } from "../utils/Waters";

/** The Earth from space, half as fine as the map or better. */
export interface EarthPictures {
  land: ImageBitmap;
  sea: ImageBitmap;
  /** 24 metres to a level of grey. */
  altitude: ImageBitmap;
}

/** The altitude's name among the pictures of a map's layers. */
export const ALTITUDE = "altitude";

/** How far to the north the highest mountain reaches on the picture, tiles. */
const TALL = 16;
/** The longest shadow, in steps of about a tile. */
const SHADOW = 18;
/** How far the ground's hardness is spread to make a mountain, tiles. */
const SPREAD = 9;
/** How far a tile looks around itself to be painted, tiles. */
const LOOKS = Math.max(TALL, SHADOW) + SPREAD;
/** Painted in strips of so many rows: no single task the driver may kill. */
const STRIP = 256;
/** Smaller copies of it, for the map seen from afar. */
const COPIES = 3;

/** The colours a player may change, in the order of paint.frag.glsl's uTint. */
const TINTED = [
  "oceanColor",
  "sandColor",
  "plainsColor",
  "highlandColor",
  "mountainColor",
] as const;

export class MapPaint {
  private readonly program: WebGLProgram;
  private readonly hardProgram: WebGLProgram;
  private readonly liftProgram: WebGLProgram;
  /** R8 at half the size, how high each place stands (lift.frag.glsl). */
  private readonly lift: WebGLTexture;
  private readonly liftFbo: WebGLFramebuffer;
  private readonly halfW: number;
  private readonly halfH: number;
  private readonly quad: WebGLVertexArrayObject;
  private readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  /** R8, 1 where a bomb took everything. */
  private readonly blastedTex: WebGLTexture;
  private readonly blasted: Uint8Array;
  /** The Earth's own picture; clear where there is no world. */
  land: WebGLTexture | null = null;
  private sea: WebGLTexture | null = null;
  private altitude: WebGLTexture | null = null;
  /** The colours the seas are known for (Waters.ts). */
  private waters: WebGLTexture | null = null;
  /** How much of the painting there is over plain colours, land and sea. */
  private readonly share = [1, 1];
  private readonly tint = new Float32Array(TINTED.length * 3).fill(1);
  private readonly uniform: (name: string) => WebGLUniformLocation | null;
  /** Where it has to be painted again; null: everywhere. */
  private stale: TerrainRect[] | null = null;
  /** Where the land itself changed since `lift` was worked out. */
  private moved: TerrainRect[] = [];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    /** Alpha: the kind and the height of each tile (ColorUtils.ts). */
    private readonly terrain: WebGLTexture,
    private readonly mapW: number,
    private readonly mapH: number,
  ) {
    this.program = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shaderSrc(paintFragSrc, { TALL, SHADOW }),
      "MapPaint",
    );
    this.hardProgram = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      hardFragSrc,
      "MapPaint.hard",
    );
    this.liftProgram = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      liftFragSrc,
      "MapPaint.lift",
    );
    this.halfW = Math.ceil(mapW / 2);
    this.halfH = Math.ceil(mapH / 2);
    this.lift = this.half(gl.R8, gl.RED, gl.LINEAR);
    this.liftFbo = this.target(this.lift);
    this.uniform = uniformsOf(gl, this.program);
    this.quad = createFullscreenQuad(gl);
    this.tex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, COPIES);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR,
    );
    this.fbo = this.target(this.tex);
    this.blasted = new Uint8Array(mapW * mapH);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.blastedTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: this.blasted,
      filter: gl.NEAREST,
    });
  }

  /** A picture at half the map's size. */
  private half(
    internalFormat: number,
    format: number,
    filter: number,
  ): WebGLTexture {
    const { gl, halfW: width, halfH: height } = this;
    const type = gl.UNSIGNED_BYTE;
    const size = { width, height, internalFormat, format, type };
    return createTexture2D(gl, { ...size, data: null, filter });
  }

  /** What to draw to, for it to be in `tex`. */
  private target(tex: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  texture(): WebGLTexture {
    return this.tex;
  }

  /** What the Earth looks like, or null for a world of its own. */
  setEarth(pictures: EarthPictures | null): void {
    for (const t of [this.land, this.sea, this.altitude, this.waters]) {
      if (t !== null) this.gl.deleteTexture(t);
    }
    this.land = pictures && this.pictureOf(pictures.land);
    this.sea = pictures && this.pictureOf(pictures.sea);
    this.altitude = pictures && this.pictureOf(pictures.altitude);
    this.waters = pictures && this.watersPicture();
    if (this.altitude !== null) {
      // Its smaller copies tell what is around a place.
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.altitude);
      gl.generateMipmap(gl.TEXTURE_2D);
      const filter = gl.LINEAR_MIPMAP_LINEAR;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    }
    this.all();
  }

  private pictureOf(image: ImageBitmap): WebGLTexture {
    const gl = this.gl;
    const tex = createTexture2D(gl, {
      width: image.width,
      height: image.height,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.LINEAR,
    });
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
    return tex;
  }

  private watersPicture(): WebGLTexture {
    const gl = this.gl;
    const { w, h, data } = watersOf(this.mapW, this.mapH);
    return createTexture2D(gl, {
      width: w,
      height: h,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data,
      filter: gl.LINEAR,
    });
  }

  /** 1 the painting, 0 plain colours. */
  setShare(where: "land" | "sea", share: number): void {
    const i = where === "land" ? 0 : 1;
    const value = Math.max(0, Math.min(1, share));
    if (this.share[i] === value) return;
    this.share[i] = value;
    this.all();
  }

  /** The player's own colours, over those of the painting. */
  setColors(colors: TerrainColorOverrides | undefined): void {
    TINTED.forEach((name, i) => {
      const usual = hexToRgb(renderDefaults.terrain[name])!;
      const mine = colors?.[name] ?? usual;
      for (let k = 0; k < 3; k++) {
        this.tint[i * 3 + k] = (mine[k] + 1) / (usual[k] + 1);
      }
    });
    this.all();
  }

  /** Bombs took everything off these tiles. */
  blast(tiles: readonly number[]): void {
    const { mapW, mapH, blasted } = this;
    let [x0, y0, x1, y1] = [mapW, mapH, -1, -1];
    for (const t of tiles) {
      if (t < 0 || t >= blasted.length || blasted[t] !== 0) continue;
      blasted[t] = 255;
      const x = t % mapW;
      const y = (t - x) / mapW;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    if (x1 >= 0) this.scar({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }

  /** The same for the whole map at once: 1 (or more) where one fell. */
  setBlasted(mask: Uint8Array): void {
    if (mask.length !== this.blasted.length) return;
    for (let i = 0; i < mask.length; i++) this.blasted[i] = mask[i] ? 255 : 0;
    this.scar({ x: 0, y: 0, w: this.mapW, h: this.mapH });
  }

  private scar(r: TerrainRect): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.blastedTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.mapW);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      r.x,
      r.y,
      r.w,
      r.h,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.blasted,
      r.y * this.mapW + r.x,
    );
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    this.stale?.push(r);
  }

  private all(): void {
    this.stale = null;
  }

  /** The land changed there: to be painted again, with all that looks at it. */
  paint(rects: readonly TerrainRect[]): void {
    this.stale?.push(...rects);
    this.moved.push(...rects);
  }

  /** Paints what is stale. Leaves the canvas bound. */
  flush(): void {
    if (this.stale?.length === 0) return;
    const rects = this.stale ?? [{ x: 0, y: 0, w: this.mapW, h: this.mapH }];
    const moved = this.stale === null ? rects : this.moved;
    this.stale = [];
    this.moved = [];
    const { gl, mapW, mapH } = this;
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.bindVertexArray(this.quad);
    if (moved.length > 0) this.raise(moved);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, mapW, mapH);
    gl.useProgram(this.program);
    const uniform = this.uniform;
    this.bind(uniform, [
      ["uTerrain", this.terrain],
      ["uBlasted", this.blastedTex],
      ["uLand", this.land ?? this.blastedTex],
      ["uSea", this.sea ?? this.blastedTex],
      ["uAltitude", this.altitude ?? this.blastedTex],
      ["uLift", this.lift],
      ["uWaters", this.waters ?? this.blastedTex],
    ]);
    gl.uniform1f(uniform("uEarth"), this.isEarth() ? 1 : 0);
    gl.uniform2f(uniform("uShare"), this.share[0], this.share[1]);
    gl.uniform3fv(uniform("uTint"), this.tint);
    for (const r of rects) this.fill(r, LOOKS, mapW, mapH);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  private isEarth(): boolean {
    return this.land !== null && this.sea !== null && this.altitude !== null;
  }

  private bind(
    uniform: (name: string) => WebGLUniformLocation | null,
    textures: readonly (readonly [string, WebGLTexture])[],
  ): void {
    const gl = this.gl;
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(uniform(name), i);
    });
  }

  /** Works out how high the land stands there. */
  private raise(rects: readonly TerrainRect[]): void {
    const { gl, halfW, halfH } = this;
    // Only while it lasts: it is not needed again until the land changes.
    const hard = this.half(gl.RG8, gl.RG, gl.NEAREST);
    const hardFbo = this.target(hard);
    const around = rects.map((r) => ({
      x: r.x >> 1,
      y: r.y >> 1,
      w: (r.w >> 1) + 2,
      h: (r.h >> 1) + 2,
    }));
    gl.viewport(0, 0, halfW, halfH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, hardFbo);
    gl.useProgram(this.hardProgram);
    this.bind(uniformsOf(gl, this.hardProgram), [["uTerrain", this.terrain]]);
    for (const r of around) this.fill(r, SPREAD, halfW, halfH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.liftFbo);
    gl.useProgram(this.liftProgram);
    const uniform = uniformsOf(gl, this.liftProgram);
    this.bind(uniform, [
      ["uHard", hard],
      ["uAltitude", this.altitude ?? this.blastedTex],
    ]);
    gl.uniform1f(uniform("uEarth"), this.isEarth() ? 1 : 0);
    for (const r of around) this.fill(r, SPREAD >> 1, halfW, halfH);
    gl.deleteFramebuffer(hardFbo);
    gl.deleteTexture(hard);
  }

  /** Draws there, and `margin` further all round. */
  private fill(r: TerrainRect, margin: number, w: number, h: number): void {
    const gl = this.gl;
    const x = Math.max(0, r.x - margin);
    const right = Math.min(w, r.x + r.w + margin);
    const bottom = Math.min(h, r.y + r.h + margin);
    for (let y = Math.max(0, r.y - margin); y < bottom; y += STRIP) {
      gl.scissor(x, y, right - x, Math.min(STRIP, bottom - y));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteProgram(this.hardProgram);
    gl.deleteProgram(this.liftProgram);
    gl.deleteVertexArray(this.quad);
    gl.deleteFramebuffer(this.fbo);
    gl.deleteFramebuffer(this.liftFbo);
    for (const t of [
      this.tex,
      this.lift,
      this.blastedTex,
      this.land,
      this.sea,
      this.altitude,
      this.waters,
    ]) {
      if (t !== null) gl.deleteTexture(t);
    }
  }
}
