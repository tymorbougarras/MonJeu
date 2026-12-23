/**
 * BorderComputePass — tile-resolution pass that computes per-tile border flags.
 *
 * Runs at tile resolution (mapW × mapH), over the ground whose borders may have
 * changed (StaleBorders.ts), and writes to an RGBA8 texture:
 *   R = border type: 0 = interior, 0.5 = normal border, 1.0 = highlight border
 *   G = 1 on the bank of a river that runs inside one country, where there is
 *       no border: the same land goes on across the water
 *   B = unused (was defense proximity — now computed per-tile by DefenseCoveragePass)
 *
 * Both MapOverlayPass (daytime) and the night stamp overlay read this buffer
 * instead of independently computing neighbor checks. Border thickening is
 * computed once here via an N-tile Chebyshev radius expansion.
 */

import type { Area } from "../influence/InfluenceBoard";
import type { RenderSettings } from "../RenderSettings";
import borderComputeFragSrc from "../shaders/border-compute/border-compute.frag.glsl?raw";
import fullscreenNoUvVertSrc from "../shaders/shared/fullscreen-no-uv.vert.glsl?raw";
import {
  createFullscreenQuad,
  createProgram,
  createTexture2D,
  shaderSrc,
} from "../utils/GlUtils";
import { drawIn } from "../utils/HotGround";
import { RIVER_REACH } from "../utils/Rivers";
import { StaleBorders } from "../utils/StaleBorders";
import { TILE_DEFINES } from "../utils/TileCodec";
import { BorderScatterPass } from "./BorderScatterPass";

/** Max player smallID supported by the relationship texture. */
const RELATION_TEX_SIZE = 1024;

// ---------------------------------------------------------------------------
// BorderComputePass
// ---------------------------------------------------------------------------

export class BorderComputePass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private program: WebGLProgram;
  private vao: WebGLVertexArrayObject;

  private borderTex: WebGLTexture;
  private borderFbo: WebGLFramebuffer;
  private mapW: number;
  private mapH: number;

  private relationTex: WebGLTexture;

  private uMapSize: WebGLUniformLocation;
  private uHighlightOwner: WebGLUniformLocation;
  private uHighlightThicken: WebGLUniformLocation;

  private highlightOwner = 0;
  /**
   * The ground that more than a few tiles changed on: the highlighted owner,
   * the relation between two countries, a whole front in one frame.
   */
  private readonly stale: StaleBorders;
  /** The relation matrix as `relationTex` holds it. */
  private readonly relations = new Uint8Array(
    RELATION_TEX_SIZE * RELATION_TEX_SIZE,
  );

  /** Incremental per-tile recompute, for the tiles that change one by one. */
  private scatter!: BorderScatterPass;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    tileTex: WebGLTexture,
    /** Alpha: the kind of each tile (ColorUtils.ts). */
    private readonly terrainTex: WebGLTexture,
    isLand: (x: number, y: number) => boolean,
    /** Reads whose the tiles of the row `y` are. */
    private readonly ownersAlong: (y: number, into: Uint16Array) => void,
    settings: RenderSettings,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = mapW;
    this.mapH = mapH;
    this.stale = new StaleBorders(mapW, mapH);
    this.stale.all();

    this.program = createProgram(
      gl,
      fullscreenNoUvVertSrc,
      shaderSrc(borderComputeFragSrc, { ...TILE_DEFINES, RIVER_REACH }),
      "BorderComputePass",
    );

    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize")!;
    this.uHighlightOwner = gl.getUniformLocation(
      this.program,
      "uHighlightOwner",
    )!;
    this.uHighlightThicken = gl.getUniformLocation(
      this.program,
      "uHighlightThicken",
    )!;

    // Texture unit binding
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTileTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uRelationTex"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTerrain"), 2);

    // --- Relationship texture (R8UI, RELATION_TEX_SIZE × RELATION_TEX_SIZE) ---
    this.relationTex = createTexture2D(gl, {
      width: RELATION_TEX_SIZE,
      height: RELATION_TEX_SIZE,
      internalFormat: gl.R8UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });

    // --- RGBA8 border buffer at tile resolution ---
    // R = border type, G = river bank, A = relation
    this.borderTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: null,
      filter: gl.NEAREST,
    });

    // FBO
    this.borderFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.borderFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      this.borderTex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    // Fullscreen quad VAO [0,1]
    this.vao = createFullscreenQuad(gl);

    // Store tileTex reference for binding
    this._tileTex = tileTex;

    this.scatter = new BorderScatterPass(
      gl,
      mapW,
      mapH,
      this.borderTex,
      tileTex,
      this.relationTex,
      terrainTex,
      isLand,
      settings,
    );
  }

  private _tileTex: WebGLTexture;

  /** Set the highlighted player's ownerID (0 = no highlight). */
  setHighlightOwner(ownerID: number): void {
    if (ownerID === this.highlightOwner) return;
    // Its band is baked in the borders of its own land alone.
    if (!this.isLargeMap) {
      this.stale.country(this.highlightOwner);
      this.stale.country(ownerID);
    }
    this.highlightOwner = ownerID;
    this.scatter.setHighlightOwner(this.bakedHighlight());
  }

  /**
   * On massive maps (e.g. World 10000 with 50M tiles) the highlight is never
   * baked: BorderStampPass draws it by itself.
   */
  private get isLargeMap(): boolean {
    return this.mapW * this.mapH > 40_000_000;
  }

  private bakedHighlight(): number {
    return this.isLargeMap ? 0 : this.highlightOwner;
  }

  /**
   * Upload a relationship matrix (R8UI, size × size).
   * Values: 0 = neutral, 1 = friendly, 2 = embargo.
   * Indexed by [ownerA, ownerB]. Size must be ≤ RELATION_TEX_SIZE.
   */
  updateRelations(data: Uint8Array, size: number): void {
    const s = Math.min(size, RELATION_TEX_SIZE);
    if (!this.takeRelations(data, s)) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.relationTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      s,
      s,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      data,
    );
  }

  /** Notes which relations changed, and between whom; false when none did. */
  private takeRelations(data: Uint8Array, size: number): boolean {
    const known = this.relations;
    let changed = false;
    for (let other = 0; other < size; other++) {
      const from = other * size;
      const to = other * RELATION_TEX_SIZE;
      for (let owner = 0; owner < size; owner++) {
        if (known[to + owner] === data[from + owner]) continue;
        known[to + owner] = data[from + owner];
        this.stale.between(owner, other);
        changed = true;
      }
    }
    return changed;
  }

  /**
   * Force a full recompute next draw. Use this when tile state has been
   * replaced wholesale (initial load, seek) — individual `patchTile` calls
   * would be too many to be cheaper than rebuilding the whole map.
   */
  markGlobalDirty(): void {
    this.stale.recount(this.ownersAlong);
    this.stale.all();
    this.scatter.clear();
  }

  /**
   * Notify that one tile changed owner (from `prevOwner` to `newOwner`).
   * Schedules incremental border recompute for that tile + its 4 cardinal
   * neighbors — or, when the change touches the highlighted owner, a wider box
   * so the highlight band's inner edge keeps up. Cheap: ~5 points per call in
   * the common case. Caller is responsible for ensuring tileTex contains the
   * new state before the next draw — TerritoryPass.flushTileTexture takes care
   * of that.
   */
  patchTile(x: number, y: number, prevOwner: number, newOwner: number): void {
    this.stale.tileTaken(x, y, prevOwner, newOwner);
    if (this.stale.isAll) return;
    const maxScatter = Math.min(
      32768,
      Math.max(2048, Math.floor((this.mapW * this.mapH) / 1000)),
    );
    if (this.scatter.count > maxScatter) {
      const thick = Math.floor(this.settings.mapOverlay.highlightThicken);
      this.stale.around(x, y, Math.max(RIVER_REACH + 1, thick));
      return;
    }
    this.scatter.pushWithNeighbors(x, y, prevOwner, newOwner);
  }

  /** The border buffer texture (RG8, tile resolution). */
  getBorderTex(): WebGLTexture {
    return this.borderTex;
  }

  /**
   * Update border flags for the current frame: the stale ground on screen
   * (`view`, tiles; null for the whole map) with a share of the rest, and the
   * per-tile patches queued via `patchTile`.
   *
   * Exit GL state: default framebuffer bound and viewport at map size, or all
   * unchanged when there was nothing to do. Caller must restore the viewport
   * before subsequent draws.
   */
  draw(view: Area | null): void {
    if (!this.stale.isEmpty) this.drawStale(view);
    if (this.scatter.count > 0) this.scatter.flush();
  }

  private drawStale(view: Area | null): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.borderFbo);
    gl.viewport(0, 0, this.mapW, this.mapH);
    gl.disable(gl.BLEND);

    gl.useProgram(this.program);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    gl.uniform1ui(this.uHighlightOwner, this.bakedHighlight());
    gl.uniform1i(
      this.uHighlightThicken,
      Math.floor(this.settings.mapOverlay.highlightThicken),
    );

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this._tileTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.relationTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.terrainTex);

    gl.bindVertexArray(this.vao);
    drawIn(gl, this.stale.take(view));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.borderTex);
    gl.deleteTexture(this.relationTex);
    gl.deleteFramebuffer(this.borderFbo);
    this.scatter.dispose();
  }
}
