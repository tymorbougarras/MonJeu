/**
 * HeatManager — GPU-side fallout heat decay and transition detection.
 *
 * Extracted from FalloutBloomPass. Owns the heat ping-pong textures, the
 * previous-tile-state snapshot, and the combined transition+decay shader.
 *
 * Used by both FalloutBloomPass (bloom extract reads heat) and LightmapPass
 * (fallout light reads heat). Shared heat textures come from GPUResources.
 */

import type { TerrainRect } from "../../types";
import type { RenderSettings } from "../RenderSettings";
import {
  createFullscreenQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
} from "./GlUtils";
import { drawIn, HotGround } from "./HotGround";
import { TILE_DEFINES } from "./TileCodec";

import heatDecayFragSrc from "../shaders/fallout-bloom/heat-decay.frag.glsl?raw";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";

export class HeatManager {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;
  private mapH: number;
  private tileTex: WebGLTexture;

  // Heat ping-pong (R8, per-tile: 255=fresh, decays toward 0)
  private heatTexA: WebGLTexture;
  private heatTexB: WebGLTexture;
  private heatFboA: WebGLFramebuffer;
  private heatFboB: WebGLFramebuffer;
  /** 0 = read A / write B, 1 = read B / write A */
  private heatCurrent = 0;

  // Previous tile state (R16UI) — GPU-side snapshot for transition detection
  private prevTileTex: WebGLTexture;
  private prevTileFbo: WebGLFramebuffer;
  private tileTexReadFbo: WebGLFramebuffer;
  /** True on first frame — blit tileTex→prevTileTex without transitions. */
  private needsPrevTileCopy = true;

  // Pending CPU → GPU writes
  private pendingDecay = 0;
  /**
   * Where heat may be non-zero: the only squares that are worked on. A tile
   * joins them whenever its fallout bit flips; while there are none,
   * updateHeat() does no GPU work at all.
   */
  readonly hot: HotGround;
  /** A fallout bit has flipped since the last update. */
  private transitions = false;

  // Decay program
  private decayProg: WebGLProgram;
  private uDecayMapSize: WebGLUniformLocation;
  private uDecayAmount: WebGLUniformLocation;

  // Geometry
  private quadVao: WebGLVertexArrayObject;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    tileTex: WebGLTexture,
    heatTexA: WebGLTexture,
    heatTexB: WebGLTexture,
    settings: RenderSettings,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = mapW;
    this.mapH = mapH;
    this.tileTex = tileTex;
    this.hot = new HotGround(mapW, mapH);
    this.heatTexA = heatTexA;
    this.heatTexB = heatTexB;

    this.heatFboA = this.createFboFor(heatTexA);
    this.heatFboB = this.createFboFor(heatTexB);

    // Previous tile state texture (R16UI, for GPU transition detection)
    this.prevTileTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.R16UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_SHORT,
      data: null,
      filter: gl.NEAREST,
    });
    this.prevTileFbo = this.createFboFor(this.prevTileTex);
    this.tileTexReadFbo = this.createFboFor(tileTex);

    // Decay program (tile-space, combined transition + decay)
    this.decayProg = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shaderSrc(heatDecayFragSrc, TILE_DEFINES),
      "HeatManager",
    );
    this.uDecayMapSize = gl.getUniformLocation(this.decayProg, "uMapSize")!;
    this.uDecayAmount = gl.getUniformLocation(this.decayProg, "uDecay")!;
    gl.useProgram(this.decayProg);
    gl.uniform1i(gl.getUniformLocation(this.decayProg, "uHeatTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.decayProg, "uTileTex"), 1);
    gl.uniform1i(gl.getUniformLocation(this.decayProg, "uPrevTileTex"), 2);

    this.quadVao = createFullscreenQuad(gl);
  }

  private createFboFor(tex: WebGLTexture): WebGLFramebuffer {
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

  /** Current heat read texture. */
  private get heatReadTex(): WebGLTexture {
    return this.heatCurrent === 0 ? this.heatTexA : this.heatTexB;
  }
  private get heatWriteFbo(): WebGLFramebuffer {
    return this.heatCurrent === 0 ? this.heatFboB : this.heatFboA;
  }
  private swapHeat(): void {
    this.heatCurrent = 1 - this.heatCurrent;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Current heat texture for reading (bloom extract and lightmap). */
  getHeatTex(): WebGLTexture {
    return this.heatReadTex;
  }

  /** True when radioactive fallout heat is non-zero anywhere on the map. */
  get isHeatActive(): boolean {
    return !this.hot.isCold;
  }

  /**
   * Run GPU heat update: detect fallout-bit transitions, apply decay,
   * then snapshot tileTex → prevTileTex.
   *
   * Call once per frame after tile texture is flushed to GPU.
   */
  updateHeat(): void {
    const gl = this.gl;
    const mw = this.mapW;
    const mh = this.mapH;

    // 1. First frame: copy tileTex → prevTileTex, skip transitions
    if (this.needsPrevTileCopy) {
      this.blitTileToPrev();
      this.needsPrevTileCopy = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // Fallout there from the start was never stamped: nothing is hot.
      this.hot.clear();
      this.transitions = false;
      this.pendingDecay = 0;
      return;
    }

    // 2. No heat anywhere, and no fallout bit can change without flipped()
    // being called first (TerritoryPass tells every flip before the tile
    // flush reaches the GPU). prevTileTex can go stale in owner bits
    // only, which the transition test ignores — so skip all GPU work,
    // including the prev-tile blit. The same goes for the cold squares.
    if (!this.isHeatActive) {
      this.pendingDecay = 0;
      return;
    }
    // Between two ticks nothing cools and nothing flips: this pass would write
    // what it reads. Six frames in ten skip it.
    if (this.pendingDecay === 0 && !this.transitions) return;
    this.transitions = false;

    // 3. Combined transition detection + decay (GPU ping-pong)
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.heatWriteFbo);
    gl.viewport(0, 0, mw, mh);
    gl.disable(gl.BLEND);

    gl.useProgram(this.decayProg);
    gl.uniform2f(this.uDecayMapSize, mw, mh);
    gl.uniform1f(this.uDecayAmount, this.pendingDecay);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.heatReadTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.prevTileTex);
    gl.bindVertexArray(this.quadVao);
    const rects = this.hot.rects();
    drawIn(gl, rects);

    this.swapHeat();

    // 5. Snapshot current tileTex → prevTileTex for next frame
    for (const r of rects) this.blitTileToPrev(r);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.hot.cool(this.pendingDecay);
    this.pendingDecay = 0;
  }

  /** GPU blit: tileTex → prevTileTex (R16UI, NEAREST). */
  private blitTileToPrev(
    { x, y, w, h }: TerrainRect = { x: 0, y: 0, w: this.mapW, h: this.mapH },
  ): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.tileTexReadFbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.prevTileFbo);
    gl.blitFramebuffer(
      x,
      y,
      x + w,
      y + h,
      x,
      y,
      x + w,
      y + h,
      gl.COLOR_BUFFER_BIT,
      gl.NEAREST,
    );
  }

  /** Accumulate heat decay for one game tick. */
  decayHeat(): void {
    this.pendingDecay += this.settings.falloutBloom.heatDecayPerTick;
  }

  /**
   * The fallout bit of that tile flipped: the pass must run there (it stamps
   * fresh heat, or clears a tile taken back).
   */
  flipped(x: number, y: number): void {
    this.hot.touch(x, y);
    this.transitions = true;
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.decayProg);
    gl.deleteFramebuffer(this.heatFboA);
    gl.deleteFramebuffer(this.heatFboB);
    gl.deleteFramebuffer(this.prevTileFbo);
    gl.deleteFramebuffer(this.tileTexReadFbo);
    gl.deleteTexture(this.prevTileTex);
    gl.deleteVertexArray(this.quadVao);
  }
}
