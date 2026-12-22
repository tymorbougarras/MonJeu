/**
 * TerrainPass — renders the terrain map as a textured quad.
 *
 * Initial upload happens once; incremental updates flow through
 * applyTerrainRects() so water-nuke conversions (land → water) are reflected
 * live. Vertex shader transforms the map quad by the camera mat3; fragment
 * shader samples the RGBA8 terrain texture with nearest-neighbour filtering
 * so each terrain cell stays pixel-crisp at every zoom level.
 */

import { temperateRows } from "@sovnation/engine-lib/game/Climate";
import type { TerrainRect } from "../../types";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import reliefFragSrc from "../shaders/terrain/relief.frag.glsl?raw";
import shoreSquaresFragSrc from "../shaders/terrain/shore-squares.frag.glsl?raw";
import terrainFragSrc from "../shaders/terrain/terrain.frag.glsl?raw";
import terrainVertSrc from "../shaders/terrain/terrain.vert.glsl?raw";
import {
  buildTerrainRGBA,
  encodeTerrainTile,
  TerrainColorOverrides,
} from "../utils/ColorUtils";
import {
  createFullscreenQuad,
  createMapQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
} from "../utils/GlUtils";

/** How far a ridge's shadow falls, in tiles. */
const RELIEF_REACH = 5;
/** The relief's range (a factor on the land's colour), kept in 8 bits. */
const RELIEF_DEFINES = {
  RELIEF_REACH,
  RELIEF_MIN: 0.6,
  RELIEF_SPAN: 0.6,
};
/** Side of TerrainPass.shoreSquares()'s squares, in tiles. */
export const SHORE_SQUARE = 16;

// ---------------------------------------------------------------------------
// TerrainPass
// ---------------------------------------------------------------------------

export class TerrainPass {
  private program: WebGLProgram;
  private tex: WebGLTexture;
  /** The land's relief, one texel per tile (relief.frag.glsl). */
  private reliefTex: WebGLTexture;
  private reliefFbo: WebGLFramebuffer;
  private reliefProgram: WebGLProgram;
  private reliefQuad: WebGLVertexArrayObject;
  /** Which squares hold a shore (shore-squares.frag.glsl). */
  private shoreTex: WebGLTexture;
  private shoreFbo: WebGLFramebuffer;
  private shoreProgram: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private uCamera: WebGLUniformLocation;
  private uTime: WebGLUniformLocation | null;
  private uZoom: WebGLUniformLocation | null;
  private uPolar: WebGLUniformLocation | null;
  private uTemperateRows: WebGLUniformLocation | null;
  private polar = false;
  private readonly startMs = performance.now();
  private mapW: number;
  private mapH: number;
  // Base ocean (deep water) color; reused by applyTerrainRects and rebuilds.
  private terrainColors: TerrainColorOverrides | undefined;
  // Scratch RGBA buffer for rect sub-uploads; grown as needed and reused
  // across applyTerrainRects calls.
  private rgbaScratch = new Uint8Array(0);

  constructor(
    private gl: WebGL2RenderingContext,
    // Regenerates current per-tile terrain bytes (reflecting water-nuke
    // conversions) for the rare full re-bake in setTerrainColors. A provider
    // instead of a retained buffer: terrain bytes are map-sized (8 MB on the
    // giant map).
    private terrainSource: () => Uint8Array,
    terrainBytes: Uint8Array,
    mapW: number,
    mapH: number,
    terrainColors?: TerrainColorOverrides,
  ) {
    this.mapW = mapW;
    this.mapH = mapH;
    this.terrainColors = terrainColors;
    this.program = createProgram(
      gl,
      shaderSrc(terrainVertSrc, { MAP_W: mapW, MAP_H: mapH }),
      shaderSrc(terrainFragSrc, RELIEF_DEFINES),
      "TerrainPass",
    );
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTerrain"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uRelief"), 1);
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uTime = gl.getUniformLocation(this.program, "uTime");
    this.uZoom = gl.getUniformLocation(this.program, "uZoom");
    this.uPolar = gl.getUniformLocation(this.program, "uPolar");
    this.uTemperateRows = gl.getUniformLocation(this.program, "uTemperateRows");

    this.tex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: buildTerrainRGBA(terrainBytes, mapW, mapH, terrainColors),
      filter: gl.NEAREST, // pixel-crisp at all zoom levels
    });

    this.vao = createMapQuad(gl, mapW, mapH);

    this.reliefProgram = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shaderSrc(reliefFragSrc, RELIEF_DEFINES),
      "TerrainPass.relief",
    );
    this.reliefTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.RG8,
      format: gl.RG,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    this.reliefFbo = this.framebufferOf(this.reliefTex);
    this.shoreProgram = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shaderSrc(shoreSquaresFragSrc, { SHORE_SQUARE }),
      "TerrainPass.shoreSquares",
    );
    this.shoreTex = createTexture2D(gl, {
      width: Math.ceil(mapW / SHORE_SQUARE),
      height: Math.ceil(mapH / SHORE_SQUARE),
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    this.shoreFbo = this.framebufferOf(this.shoreTex);
    this.reliefQuad = createFullscreenQuad(gl);
    this.bakeRelief([{ x: 0, y: 0, w: mapW, h: mapH }]);
  }

  private framebufferOf(texture: WebGLTexture): WebGLFramebuffer {
    const gl = this.gl;
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fbo;
  }

  /**
   * Works the relief and the shore squares out again wherever `rects` of new
   * land may change them.
   */
  private bakeRelief(rects: readonly TerrainRect[]): void {
    const gl = this.gl;
    // The shore reaches two tiles each way, shadows fall south-east.
    const reached = rects.map((r) => ({
      x: Math.max(0, r.x - 2),
      y: Math.max(0, r.y - 2),
      right: Math.min(this.mapW, r.x + r.w + RELIEF_REACH),
      bottom: Math.min(this.mapH, r.y + r.h + RELIEF_REACH),
    }));
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.reliefQuad);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.reliefFbo);
    gl.viewport(0, 0, this.mapW, this.mapH);
    gl.useProgram(this.reliefProgram);
    gl.uniform1i(gl.getUniformLocation(this.reliefProgram, "uTerrain"), 0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const r of reached) {
      gl.scissor(r.x, r.y, r.right - r.x, r.bottom - r.y);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shoreFbo);
    gl.viewport(
      0,
      0,
      Math.ceil(this.mapW / SHORE_SQUARE),
      Math.ceil(this.mapH / SHORE_SQUARE),
    );
    gl.useProgram(this.shoreProgram);
    gl.uniform1i(gl.getUniformLocation(this.shoreProgram, "uRelief"), 0);
    gl.bindTexture(gl.TEXTURE_2D, this.reliefTex);
    for (const r of reached) {
      const x = Math.floor(r.x / SHORE_SQUARE);
      const y = Math.floor(r.y / SHORE_SQUARE);
      gl.scissor(
        x,
        y,
        Math.ceil(r.right / SHORE_SQUARE) - x,
        Math.ceil(r.bottom / SHORE_SQUARE) - y,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * Replace the base terrain colors and re-upload the whole terrain texture.
   * Called when the user changes the terrain colors in graphics settings.
   */
  setTerrainColors(terrainColors?: TerrainColorOverrides): void {
    this.terrainColors = terrainColors;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      this.mapW,
      this.mapH,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      buildTerrainRGBA(
        this.terrainSource(),
        this.mapW,
        this.mapH,
        terrainColors,
      ),
    );
  }

  /**
   * Update terrain regions in-place (e.g. land→water from a water nuke).
   * Each rect's terrain bytes are stored row-major, concatenated in `bytes`
   * in rect order. One texSubImage2D per rect — a massive bomb changes tens
   * of thousands of tiles, so per-tile 1×1 uploads are too slow. A later full
   * re-upload (setTerrainColors) regenerates from terrainSource, whose
   * backing game map already reflects these conversions.
   */
  applyTerrainRects(rects: readonly TerrainRect[], bytes: Uint8Array): void {
    if (rects.length === 0) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    let offset = 0;
    for (const r of rects) {
      const count = r.w * r.h;
      if (this.rgbaScratch.length < count * 4) {
        this.rgbaScratch = new Uint8Array(count * 4);
      }
      for (let i = 0; i < count; i++) {
        encodeTerrainTile(
          bytes[offset + i],
          this.rgbaScratch,
          i * 4,
          this.terrainColors,
        );
      }
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        r.x,
        r.y,
        r.w,
        r.h,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.rgbaScratch,
        0,
      );
      offset += count;
    }
    this.bakeRelief(rects);
  }

  /** The baked terrain texture (colour + kind/height tag in alpha). */
  texture(): WebGLTexture {
    return this.tex;
  }

  /** The land's relief (red) and shores (green), see relief.frag.glsl. */
  relief(): WebGLTexture {
    return this.reliefTex;
  }

  /** 1 where a square of SHORE_SQUARE tiles holds any shore. */
  shoreSquares(): WebGLTexture {
    return this.shoreTex;
  }

  /** SovNation: whether this map has frozen poles (the Earth). */
  setPolar(polar: boolean): void {
    this.polar = polar;
  }

  /** Render the terrain. Call with depth test disabled, no blending. */
  draw(cameraMatrix: Float32Array, zoom = 1): void {
    const gl = this.gl;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform1f(this.uTime, (performance.now() - this.startMs) / 1000);
    gl.uniform1f(this.uZoom, zoom);
    gl.uniform1f(this.uPolar, this.polar ? 1 : 0);
    const rows = temperateRows(this.mapH);
    gl.uniform2f(this.uTemperateRows, rows.from, rows.to);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.reliefTex);
    gl.activeTexture(gl.TEXTURE0);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.tex);
    gl.deleteProgram(this.reliefProgram);
    gl.deleteFramebuffer(this.reliefFbo);
    gl.deleteTexture(this.reliefTex);
    gl.deleteProgram(this.shoreProgram);
    gl.deleteFramebuffer(this.shoreFbo);
    gl.deleteTexture(this.shoreTex);
    gl.deleteVertexArray(this.reliefQuad);
    // VAO + buffer leak is acceptable on dispose (context is being destroyed)
  }
}
