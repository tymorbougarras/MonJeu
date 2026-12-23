/**
 * TerrainPass — the map under everything: the world as MapPaint painted it,
 * with its sea, its rivers, its snow and its ice in motion on top
 * (terrain.frag.glsl), in one draw call.
 *
 * The terrain's kinds are uploaded once; applyTerrainRects() updates them
 * where the land changes (water bombs: land to water), and has it painted
 * again there.
 */

import { temperateRows } from "@sovnation/engine-lib/game/Climate";
import type { TerrainRect } from "../../types";
import { dice } from "../places/Dice";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import shoreSquaresFragSrc from "../shaders/terrain/shore-squares.frag.glsl?raw";
import shoresFragSrc from "../shaders/terrain/shores.frag.glsl?raw";
import terrainFragSrc from "../shaders/terrain/terrain.frag.glsl?raw";
import terrainVertSrc from "../shaders/terrain/terrain.vert.glsl?raw";
import { BrokenIce, OPENINGS } from "../utils/BrokenIce";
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
  uniformsOf,
} from "../utils/GlUtils";
import { KeptPicture, type Sight } from "../utils/KeptPicture";
import { type Seasons, setSeasons, withSeasons } from "../utils/Season";
import { TILE_DEFINES } from "../utils/TileCodec";
import { MapPaint } from "./MapPaint";

/** Side of the noise's texture, and its cells across for each channel. */
const NOISE = 64;
const NOISE_CELLS = [8, 16, 8, 32];
/** How far shores.frag.glsl looks round a tile. */
const SHORE_LOOKS = 6;
/** How many times a second the sea moves (`ft` in terrain.frag.glsl). */
const STEPS = 6;
/** The zooms where what is drawn of it changes (uZoom, uLively there). */
const FULL_DETAIL = 2;
const FLOES = 2.6;
const HALF_TILES = 4;
/** Side of TerrainPass.shoreSquares()'s squares, in tiles. */
export const SHORE_SQUARE = 16;

// ---------------------------------------------------------------------------
// TerrainPass
// ---------------------------------------------------------------------------

export class TerrainPass {
  private program: WebGLProgram;
  /** What each tile is (alpha), with its plain colour. */
  private tex: WebGLTexture;
  readonly paint: MapPaint;
  private noiseTex: WebGLTexture;
  /** The land near water, one texel per tile (shores.frag.glsl). */
  private nearTex: WebGLTexture;
  private nearFbo: WebGLFramebuffer;
  private nearProgram: WebGLProgram;
  private fullQuad: WebGLVertexArrayObject;
  /** Which squares hold a shore (shore-squares.frag.glsl). */
  private shoreTex: WebGLTexture;
  private shoreFbo: WebGLFramebuffer;
  private shoreProgram: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private readonly uniforms: (name: string) => WebGLUniformLocation | null;
  private lively = true;
  /** The map as the camera sees it, from one step of the sea to the next. */
  private readonly kept: KeptPicture;
  /** Changes with the ground itself. */
  private version = 0;
  /** The holes and channels in the ice. */
  readonly brokenIce: BrokenIce;
  /** Tiles whose owners are to be read, when there are any. */
  private tileTex: WebGLTexture | null = null;
  private noTiles: WebGLTexture;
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
      shaderSrc(withSeasons(terrainFragSrc), { ...TILE_DEFINES, OPENINGS }),
      "TerrainPass",
    );
    this.brokenIce = new BrokenIce(gl, mapW, mapH);
    const u = (this.uniforms = uniformsOf(gl, this.program));
    gl.useProgram(this.program);
    ["uTerrain", "uPaint", "uNoise", "uTiles"].forEach((name, i) =>
      gl.uniform1i(u(name), i),
    );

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
    this.kept = new KeptPicture(gl, mapW, mapH, "TerrainPass.kept");

    this.paint = new MapPaint(gl, this.tex, mapW, mapH);
    this.paint.setColors(terrainColors);
    this.noiseTex = createTexture2D(gl, {
      width: NOISE,
      height: NOISE,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: softNoise(NOISE, NOISE_CELLS),
      filter: gl.LINEAR,
      wrap: gl.REPEAT,
    });
    this.noTiles = createTexture2D(gl, {
      width: 1,
      height: 1,
      internalFormat: gl.R16UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_SHORT,
      data: new Uint16Array(1),
      filter: gl.NEAREST,
    });

    this.nearProgram = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shoresFragSrc,
      "TerrainPass.shores",
    );
    this.nearTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.R8,
      format: gl.RED,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });
    this.nearFbo = this.framebufferOf(this.nearTex);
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
    this.fullQuad = createFullscreenQuad(gl);
    this.findShores([{ x: 0, y: 0, w: mapW, h: mapH }]);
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
   * Works the shores and their squares out again wherever `rects` of new land
   * may change them.
   */
  private findShores(rects: readonly TerrainRect[]): void {
    const gl = this.gl;
    // What there is within six tiles tells a river from the sea.
    const reached = rects.map((r) => ({
      x: Math.max(0, r.x - SHORE_LOOKS),
      y: Math.max(0, r.y - SHORE_LOOKS),
      right: Math.min(this.mapW, r.x + r.w + SHORE_LOOKS),
      bottom: Math.min(this.mapH, r.y + r.h + SHORE_LOOKS),
    }));
    gl.disable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.fullQuad);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.nearFbo);
    gl.viewport(0, 0, this.mapW, this.mapH);
    gl.useProgram(this.nearProgram);
    gl.uniform1i(gl.getUniformLocation(this.nearProgram, "uTerrain"), 0);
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
    gl.uniform1i(gl.getUniformLocation(this.shoreProgram, "uShores"), 0);
    gl.bindTexture(gl.TEXTURE_2D, this.nearTex);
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
    this.paint.setColors(terrainColors);
    this.version++;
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
    this.findShores(rects);
    this.paint.paint(rects);
    this.version++;
  }

  /** The baked terrain texture (colour + kind/height tag in alpha). */
  texture(): WebGLTexture {
    return this.tex;
  }

  /** The land near water (shores.frag.glsl). */
  shores(): WebGLTexture {
    return this.nearTex;
  }

  /** 1 where a square of SHORE_SQUARE tiles holds any shore. */
  shoreSquares(): WebGLTexture {
    return this.shoreTex;
  }

  /** Whose land it is (TileCodec.ts), once there is such a texture. */
  setTiles(tileTex: WebGLTexture): void {
    this.tileTex = tileTex;
  }

  /** Whether the sea moves (the map's quality). */
  setLively(lively: boolean): void {
    this.lively = lively;
  }

  /** Paints what is to be painted. Call before anything is drawn. */
  prepare(): void {
    this.paint.flush();
  }

  /**
   * Has the terrain ready for drawKept(): it moves by steps, and is painted
   * once for each. Whatever else changes on it shows at the next one.
   */
  keep(sight: Sight, zoom: number, seasons: Seasons, plain: boolean): void {
    const now = performance.now();
    const step = Math.floor(((now - this.startMs) / 1000) * STEPS);
    const near = zoom < FLOES ? "far" : zoom < HALF_TILES ? "near" : "close";
    const key = [
      step,
      zoom < FULL_DETAIL ? zoom : near,
      plain,
      this.version,
      this.brokenIce.isOpening(now) ? now : 0,
    ].join();
    const fine = zoom < HALF_TILES ? 1 : 2;
    this.kept.prepare(sight, fine, key, (camera) =>
      this.draw(camera, zoom, seasons, plain),
    );
  }

  /** Lays what keep() got ready; false when there is nothing, for draw(). */
  drawKept(cameraMatrix: Float32Array): boolean {
    return this.kept.draw(cameraMatrix);
  }

  /**
   * Render the terrain. Call with depth test disabled, no blending. `plain`:
   * without its colours, for the alt view.
   */
  draw(
    cameraMatrix: Float32Array,
    zoom: number,
    seasons: Seasons,
    plain: boolean,
  ): void {
    const { gl, uniforms: u } = this;
    gl.useProgram(this.program);
    gl.uniformMatrix3fv(u("uCamera"), false, cameraMatrix);
    gl.uniform1f(u("uTime"), (performance.now() - this.startMs) / 1000);
    gl.uniform1f(u("uZoom"), zoom);
    setSeasons(gl, u, seasons, 4, this.noiseTex);
    const rows = temperateRows(this.mapH);
    gl.uniform2f(u("uTemperateRows"), rows.from, rows.to);
    gl.uniform1f(u("uLively"), this.lively ? 1 : 0);
    gl.uniform1f(u("uPlain"), plain ? 1 : 0);
    const cracks = this.brokenIce.texture();
    gl.uniform1f(u("uCracked"), cracks === null ? 0 : 1);
    if (cracks !== null) {
      const opening = this.brokenIce.opening(performance.now());
      gl.uniform4fv(u("uOpenings[0]"), opening);
    }
    gl.uniform1i(u("uBroken"), 5);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, cracks ?? this.noiseTex);

    const textures = [
      this.tex,
      this.paint.texture(),
      this.noiseTex,
      this.tileTex ?? this.noTiles,
    ];
    textures.forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    });
    gl.activeTexture(gl.TEXTURE0);

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.tex);
    this.paint.dispose();
    this.kept.dispose();
    this.brokenIce.dispose();
    gl.deleteTexture(this.noiseTex);
    gl.deleteTexture(this.noTiles);
    gl.deleteProgram(this.nearProgram);
    gl.deleteFramebuffer(this.nearFbo);
    gl.deleteTexture(this.nearTex);
    gl.deleteProgram(this.shoreProgram);
    gl.deleteFramebuffer(this.shoreFbo);
    gl.deleteTexture(this.shoreTex);
    gl.deleteVertexArray(this.fullQuad);
    // VAO + buffer leak is acceptable on dispose (context is being destroyed)
  }
}

/** Four soft noises in one texture that tiles, `cells` across each. */
function softNoise(side: number, cells: readonly number[]): Uint8Array {
  const data = new Uint8Array(side * side * 4);
  cells.forEach((n, channel) => {
    const at = (x: number, y: number) =>
      dice((x + n) % n, (y + n) % n, 200 + channel);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const [i, u] = eased((x * n) / side);
        const [j, v] = eased((y * n) / side);
        const top = at(i, j) * (1 - u) + at(i + 1, j) * u;
        const low = at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u;
        data[(y * side + x) * 4 + channel] = 255 * (top * (1 - v) + low * v);
      }
    }
  });
  return data;
}

function eased(v: number): [cell: number, share: number] {
  const cell = Math.floor(v);
  const f = v - cell;
  return [cell, f * f * (3 - 2 * f)];
}
