/**
 * MapPaint — the world as a painting, one texel to a tile (paint.frag.glsl):
 * the land, its relief and the sea floor are worked out once, and again only
 * where the land changes or a bomb falls. What is drawn each frame
 * (TerrainPass) reads it and adds what moves.
 */

import type { TerrainRect } from "../../types";
import renderDefaults from "../render-settings.json";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import paintFragSrc from "../shaders/terrain/paint.frag.glsl?raw";
import type { TerrainColorOverrides } from "../utils/ColorUtils";
import { hexToRgb } from "../utils/ColorUtils";
import {
  createFullscreenQuad,
  createProgram,
  createTexture2D,
  uniformsOf,
} from "../utils/GlUtils";

/** The Earth from space, half as fine as the map or better. */
export interface EarthPictures {
  land: ImageBitmap;
  sea: ImageBitmap;
  /** 24 metres to a level of grey. */
  altitude: ImageBitmap;
}

/** The altitude's name among the pictures of a map's layers. */
export const ALTITUDE = "altitude";

/** How far a tile looks around itself to be painted, tiles. */
const LOOKS = 6;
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
  private readonly quad: WebGLVertexArrayObject;
  private readonly tex: WebGLTexture;
  private readonly fbo: WebGLFramebuffer;
  /** R8, 1 where a bomb took everything. */
  private readonly blastedTex: WebGLTexture;
  private readonly blasted: Uint8Array;
  private land: WebGLTexture | null = null;
  private sea: WebGLTexture | null = null;
  private altitude: WebGLTexture | null = null;
  /** How much of the painting there is over plain colours, land and sea. */
  private readonly share = [1, 1];
  private readonly tint = new Float32Array(TINTED.length * 3).fill(1);
  private readonly uniform: (name: string) => WebGLUniformLocation | null;
  /** Where it has to be painted again; null: everywhere. */
  private stale: TerrainRect[] | null = null;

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
      paintFragSrc,
      "MapPaint",
    );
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
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.tex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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

  texture(): WebGLTexture {
    return this.tex;
  }

  /** What the Earth looks like, or null for a world of its own. */
  setEarth(pictures: EarthPictures | null): void {
    for (const t of [this.land, this.sea, this.altitude]) {
      if (t !== null) this.gl.deleteTexture(t);
    }
    this.land = pictures && this.pictureOf(pictures.land);
    this.sea = pictures && this.pictureOf(pictures.sea);
    this.altitude = pictures && this.pictureOf(pictures.altitude);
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
    this.paint([r]);
  }

  private all(): void {
    this.stale = null;
  }

  /** These have to be painted again, with all that looks at them. */
  paint(rects: readonly TerrainRect[]): void {
    this.stale?.push(...rects);
  }

  /** Paints what is stale. Leaves the canvas bound. */
  flush(): void {
    if (this.stale?.length === 0) return;
    const rects = this.stale ?? [{ x: 0, y: 0, w: this.mapW, h: this.mapH }];
    this.stale = [];
    const { gl, mapW, mapH } = this;
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, mapW, mapH);
    gl.useProgram(this.program);
    const earth =
      this.land !== null && this.sea !== null && this.altitude !== null;
    const textures: [string, WebGLTexture][] = [
      ["uTerrain", this.terrain],
      ["uBlasted", this.blastedTex],
      ["uLand", this.land ?? this.blastedTex],
      ["uSea", this.sea ?? this.blastedTex],
      ["uAltitude", this.altitude ?? this.blastedTex],
    ];
    textures.forEach(([name, tex], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(this.uniform(name), i);
    });
    gl.uniform1f(this.uniform("uEarth"), earth ? 1 : 0);
    gl.uniform2f(this.uniform("uShare"), this.share[0], this.share[1]);
    gl.uniform3fv(this.uniform("uTint"), this.tint);
    gl.bindVertexArray(this.quad);
    for (const r of rects) {
      const x = Math.max(0, r.x - LOOKS);
      const right = Math.min(mapW, r.x + r.w + LOOKS);
      const bottom = Math.min(mapH, r.y + r.h + LOOKS);
      for (let y = Math.max(0, r.y - LOOKS); y < bottom; y += STRIP) {
        gl.scissor(x, y, right - x, Math.min(STRIP, bottom - y));
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.quad);
    gl.deleteFramebuffer(this.fbo);
    for (const t of [
      this.tex,
      this.blastedTex,
      this.land,
      this.sea,
      this.altitude,
    ]) {
      if (t !== null) gl.deleteTexture(t);
    }
  }
}
