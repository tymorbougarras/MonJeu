/**
 * TerritoryPass — territory fill + stale-nuke ground.
 *
 * Draws only what should be darkened by the night cycle:
 *   - Owned territory (player color fill)
 *   - Any fallout tile (stale-nuke ground, overrides owned territory)
 *
 * No borders, embers, trails, or defense checkerboard — those are
 * handled by BorderStampPass and TrailPass at full brightness.
 *
 * Owns the CPU-side tile state and the drip queue that staggers tile
 * uploads across render frames.
 */

import { withRamps } from "../effects/ramp";
import type { RenderSettings } from "../RenderSettings";
import { getPaletteSize } from "../utils/ColorUtils";
import {
  createMapQuad,
  createProgram,
  shaderSrc,
  uniformsOf,
} from "../utils/GlUtils";
import { type Seasons, setSeasons, withSeasons } from "../utils/Season";
import { FALLOUT_BIT, OWNER_MASK, TILE_DEFINES } from "../utils/TileCodec";

import overlayVertSrc from "../shaders/map-overlay/overlay.vert.glsl?raw";
import territoryFragSrc from "../shaders/map-overlay/territory.frag.glsl?raw";
import { TileScatterPass } from "./TileScatterPass";

function holdsFallout(tileState: Uint16Array): boolean {
  for (let i = 0; i < tileState.length; i++) {
    if ((tileState[i] & FALLOUT_BIT) !== 0) return true;
  }
  return false;
}

/** A bomb's fire on its way outward, tiles and performance.now() ms. */
interface Fire {
  x: number;
  y: number;
  reach: number;
  from: number;
  perTile: number;
  until: number;
}
const FIRE_SLICE_MS = 30;

export class TerritoryPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;
  private mapH: number;

  private program: WebGLProgram;
  private uCamera: WebGLUniformLocation;
  private uMapSize: WebGLUniformLocation;
  private uAltView: WebGLUniformLocation;
  private uStaleNukeBase: WebGLUniformLocation;
  private uStaleNukeVariation: WebGLUniformLocation;
  private uStaleNukeAlpha: WebGLUniformLocation;
  private uStaleNukeColor: WebGLUniformLocation;
  private uSeconds: WebGLUniformLocation | null;
  private readonly startTime = performance.now();
  private uHighlightOwner: WebGLUniformLocation;
  private uHighlightBrighten: WebGLUniformLocation;
  private uShowPatterns: WebGLUniformLocation;
  private uIsTeamMode: WebGLUniformLocation;
  private uDefenseDarken: WebGLUniformLocation;
  private uSaturation: WebGLUniformLocation;
  private uTerritoryAlpha: WebGLUniformLocation;
  private uAltFillAlpha: WebGLUniformLocation;
  private highlightOwner = 0;
  private isTeamMode = false;

  private vao: WebGLVertexArrayObject;
  private tileTex: WebGLTexture;
  private paletteTex: WebGLTexture;
  private patternMetaTex: WebGLTexture;
  private patternDataTex: WebGLTexture;
  private skinAtlasTex: WebGLTexture;
  private skinLayerTex: WebGLTexture;
  private skinAnchorTex: WebGLTexture;
  private defenseCoverageTex: WebGLTexture | null = null;
  private borderTex: WebGLTexture | null = null;
  private affiliationTex: WebGLTexture | null = null;
  /** The ground's heat after a bomb (HeatManager); null: all cold. */
  private heatTex: WebGLTexture | null = null;
  /** The painted map (MapPaint), which knows how cold a place is. */
  private paintTex: WebGLTexture | null = null;
  private readonly seasonUniforms: ReturnType<typeof uniformsOf>;

  private altView = false;

  /** CPU-side tile state — what is currently on the GPU (display state). */
  private cpuTileState: Uint16Array;
  private tilesDirty = false;

  /**
   * True when a tile's fallout bit flipped since the last consume (or a full
   * state replacement happened, which may contain fallout). The renderer uses
   * this to activate the heat-decay pass only while fallout is in play.
   */
  private falloutTouched = false;

  /**
   * True after a full state replacement (initial load / seek). flushTileTexture
   * uploads the full cpuTileState via texSubImage2D and discards any queued
   * scatter patches — those are already covered by the full upload.
   */
  private fullUploadPending = false;

  /**
   * GPU scatter pass for per-frame patches. Replaces the old dirty-row bbox
   * upload — constant cost regardless of how spatially scattered patches are.
   */
  private scatter!: TileScatterPass;

  /**
   * Hook for forwarding tile changes to the border-compute pipeline so it can
   * incrementally repaint affected tiles instead of rebuilding the whole map.
   * Wired by the renderer to `borderPass.patchTile`.
   */
  private borderPatchConsumer:
    | ((x: number, y: number, prevOwner: number, newOwner: number) => void)
    | null = null;

  /**
   * Drip buckets — round-robin staggering of tile updates across render frames.
   * Each incoming change is hashed by tile ref to a fixed bucket (stable hash
   * preserves per-tile ordering across ticks). One bucket drains per render
   * frame, giving a ~bucketCount-frame buffer that smooths over network jitter.
   *
   * Each bucket is a flat number[] with interleaved [ref, state, ref, state, …]
   * pairs — avoids per-tile object allocation on the hot push path.
   */
  private readonly nBuckets: number;
  private dripBuckets: number[][] = [];
  private currentBucket = 0;

  constructor(
    gl: WebGL2RenderingContext,
    mapW: number,
    mapH: number,
    tileTex: WebGLTexture,
    paletteTex: WebGLTexture,
    patternMetaTex: WebGLTexture,
    patternDataTex: WebGLTexture,
    skinAtlasTex: WebGLTexture,
    skinLayerTex: WebGLTexture,
    skinAnchorTex: WebGLTexture,
    settings: RenderSettings,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = mapW;
    this.mapH = mapH;
    this.tileTex = tileTex;
    this.paletteTex = paletteTex;
    this.patternMetaTex = patternMetaTex;
    this.patternDataTex = patternDataTex;
    this.skinAtlasTex = skinAtlasTex;
    this.skinLayerTex = skinLayerTex;
    this.skinAnchorTex = skinAnchorTex;
    this.cpuTileState = new Uint16Array(mapW * mapH);

    this.nBuckets = Math.max(1, settings.tileDrip.bucketCount | 0);
    for (let i = 0; i < this.nBuckets; i++) this.dripBuckets.push([]);

    this.program = createProgram(
      gl,
      overlayVertSrc,
      shaderSrc(withSeasons(withRamps(territoryFragSrc)), {
        PALETTE_SIZE: getPaletteSize(),
        ...TILE_DEFINES,
      }),
      "TerritoryPass",
    );
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uMapSize = gl.getUniformLocation(this.program, "uMapSize")!;
    this.uAltView = gl.getUniformLocation(this.program, "uAltView")!;
    this.uStaleNukeBase = gl.getUniformLocation(
      this.program,
      "uStaleNukeBase",
    )!;
    this.uStaleNukeVariation = gl.getUniformLocation(
      this.program,
      "uStaleNukeVariation",
    )!;
    this.uStaleNukeAlpha = gl.getUniformLocation(
      this.program,
      "uStaleNukeAlpha",
    )!;
    this.uStaleNukeColor = gl.getUniformLocation(
      this.program,
      "uStaleNukeColor",
    )!;
    this.uSeconds = gl.getUniformLocation(this.program, "uSeconds");
    this.uHighlightOwner = gl.getUniformLocation(
      this.program,
      "uHighlightOwner",
    )!;
    this.uHighlightBrighten = gl.getUniformLocation(
      this.program,
      "uHighlightBrighten",
    )!;
    this.uShowPatterns = gl.getUniformLocation(this.program, "uShowPatterns")!;
    this.uIsTeamMode = gl.getUniformLocation(this.program, "uIsTeamMode")!;
    this.uDefenseDarken = gl.getUniformLocation(
      this.program,
      "uDefenseDarken",
    )!;
    this.uSaturation = gl.getUniformLocation(this.program, "uSaturation")!;
    this.uTerritoryAlpha = gl.getUniformLocation(
      this.program,
      "uTerritoryAlpha",
    )!;
    this.uAltFillAlpha = gl.getUniformLocation(this.program, "uAltFillAlpha")!;

    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uTileTex"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPalette"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPatternMeta"), 2);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPatternData"), 3);
    gl.uniform1i(gl.getUniformLocation(this.program, "uSkinAtlas"), 4);
    gl.uniform1i(gl.getUniformLocation(this.program, "uSkinLayer"), 5);
    gl.uniform1i(gl.getUniformLocation(this.program, "uSkinAnchor"), 6);
    gl.uniform1i(gl.getUniformLocation(this.program, "uDefenseCoverageTex"), 7);
    gl.uniform1i(gl.getUniformLocation(this.program, "uBorderTex"), 8);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAffiliation"), 9);
    gl.uniform1i(gl.getUniformLocation(this.program, "uHeatTex"), 10);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPaint"), 11);
    this.seasonUniforms = uniformsOf(gl, this.program);

    this.vao = createMapQuad(gl, mapW, mapH);

    this.scatter = new TileScatterPass(gl, mapW, mapH, tileTex);
  }

  // ---------------------------------------------------------------------------
  // Tile data upload
  // ---------------------------------------------------------------------------

  /** Live-game path: snapshot the initial tile state and clear pending drip. */
  setLiveRef(tileState: Uint16Array): void {
    const hadFallout = holdsFallout(this.cpuTileState);
    this.cpuTileState.set(tileState);
    this.clearDripBuckets();
    this.scatter.clear();
    this.fullUploadPending = true;
    this.tilesDirty = true;
    // A game with no fallout before nor after has no heat to update.
    if (hadFallout || holdsFallout(tileState)) this.falloutTouched = true;
  }

  /** smallID of a tile's owner as the map shows it, 0 for nobody's. */
  ownerAt(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.mapW || y >= this.mapH) return 0;
    return this.cpuTileState[y * this.mapW + x] & OWNER_MASK;
  }

  /**
   * Wire a consumer that will be called once per tile coordinate change while
   * scatter mode is active (i.e., not during a full upload). The renderer
   * hooks this to `borderPass.patchTile` so border recompute scales with the
   * number of changed tiles instead of full map area.
   */
  setBorderPatchConsumer(
    fn: (x: number, y: number, prevOwner: number, newOwner: number) => void,
  ): void {
    this.borderPatchConsumer = fn;
  }

  /**
   * Live delta: dispatch each changed tile into a round-robin drip bucket.
   * Stable per-ref hash means repeated updates to the same tile stay in
   * arrival order in the same bucket — last write wins when drained.
   */
  applyLiveDelta(
    tileState: Uint16Array,
    changedTiles: readonly number[],
  ): void {
    const N = this.nBuckets;
    const buckets = this.dripBuckets;
    for (let i = 0; i < changedTiles.length; i++) {
      const ref = changedTiles[i];
      const b = ((ref * 2654435761) >>> 0) % N;
      buckets[b].push(ref, tileState[ref]);
    }
  }

  /**
   * Drain the drip buckets due since the last frame: one per 60 Hz frame, so
   * a slow frame rate (a weak machine, a busy tab) drains several at once.
   * Draining only one per frame there left conquered land half-drawn for
   * seconds: stripes of border colour over bare terrain.
   */
  drainDripBucket(): void {
    const now = performance.now();
    const last = this.lastDrainAt;
    this.lastDrainAt = now;
    const due = last === 0 ? 1 : Math.round((now - last) / (1000 / 60));
    const count = Math.max(1, Math.min(this.nBuckets, due));
    for (let i = 0; i < count; i++) this.drainOneBucket();
    this.burnOn(now);
  }

  private lastDrainAt = 0;

  /** The map shows this tile's new state from now on. */
  private show(ref: number, state: number): void {
    const prev = this.cpuTileState[ref];
    if (((prev ^ state) & FALLOUT_BIT) !== 0) this.falloutTouched = true;
    this.cpuTileState[ref] = state;
    if (this.fullUploadPending) return;
    const x = ref % this.mapW;
    const y = (ref - x) / this.mapW;
    this.scatter.push(x, y, state);
    this.borderPatchConsumer?.(x, y, prev & OWNER_MASK, state & OWNER_MASK);
  }

  // A bomb kills its land in one tick, but its fire is drawn over seconds:
  // the ground turns to ash as the fire gets there, not before.

  private fires: Fire[] = [];
  /** Tiles whose fire is on its way, with the state to show then... */
  private readonly waiting = new Map<number, number>();
  /** ...and which of them it reaches when, by slices of time. */
  private readonly slices = new Map<number, number[]>();

  /**
   * A bomb goes off at (x, y): its fire starts after `quiet` seconds and
   * takes `spread` more to reach `reach` tiles.
   */
  scorch(
    x: number,
    y: number,
    reach: number,
    quiet: number,
    spread: number,
  ): void {
    const now = performance.now();
    this.fires = this.fires.filter((f) => f.until > now);
    this.fires.push({
      x,
      y,
      reach,
      from: now + quiet * 1000,
      perTile: (spread * 1000) / reach,
      until: now + (quiet + spread) * 1000,
    });
  }

  /** True when the tile keeps its look until the fire reaches it. */
  private waits(ref: number, state: number): boolean {
    if (this.waiting.size > 0 && this.waiting.has(ref)) {
      this.waiting.set(ref, state);
      return true;
    }
    if (this.fires.length === 0) return false;
    if ((state & FALLOUT_BIT) === 0) return false;
    if ((this.cpuTileState[ref] & FALLOUT_BIT) !== 0) return false;
    const x = ref % this.mapW;
    const y = (ref - x) / this.mapW;
    const now = performance.now();
    let due = Infinity;
    for (const f of this.fires) {
      const d = Math.hypot(x - f.x, y - f.y);
      if (d > f.reach * 1.15) continue;
      due = Math.min(due, f.from + d * f.perTile);
    }
    if (due === Infinity || due <= now) return false;
    this.waiting.set(ref, state);
    const slice = Math.ceil(due / FIRE_SLICE_MS);
    const tiles = this.slices.get(slice);
    if (tiles === undefined) this.slices.set(slice, [ref]);
    else tiles.push(ref);
    return true;
  }

  private burnOn(now: number): void {
    if (this.waiting.size === 0) return;
    for (const [slice, tiles] of this.slices) {
      if (slice * FIRE_SLICE_MS > now) continue;
      for (const ref of tiles) {
        this.show(ref, this.waiting.get(ref)!);
        this.waiting.delete(ref);
      }
      this.slices.delete(slice);
      this.tilesDirty = true;
    }
  }

  private forgetFires(): void {
    this.waiting.clear();
    this.slices.clear();
    this.fires = [];
  }

  private drainOneBucket(): void {
    const bucket = this.dripBuckets[this.currentBucket];
    if (bucket.length > 0) {
      for (let i = 0; i < bucket.length; i += 2) {
        if (!this.waits(bucket[i], bucket[i + 1])) {
          this.show(bucket[i], bucket[i + 1]);
        }
      }
      bucket.length = 0;
      this.tilesDirty = true;
    }
    this.currentBucket = (this.currentBucket + 1) % this.nBuckets;
  }

  /**
   * Drain every drip bucket immediately. Used during spawn phase and after
   * seek so tile state pops to current sim state without the 60Hz stagger.
   */
  flushAllDripBuckets(): void {
    let any = this.waiting.size > 0;
    for (const [ref, state] of this.waiting) this.show(ref, state);
    this.forgetFires();
    for (let b = 0; b < this.nBuckets; b++) {
      const bucket = this.dripBuckets[b];
      if (bucket.length === 0) continue;
      any = true;
      for (let i = 0; i < bucket.length; i += 2) {
        this.show(bucket[i], bucket[i + 1]);
      }
      bucket.length = 0;
    }
    if (any) {
      this.tilesDirty = true;
    }
  }

  private clearDripBuckets(): void {
    this.forgetFires();
    for (let b = 0; b < this.nBuckets; b++) this.dripBuckets[b].length = 0;
    this.currentBucket = 0;
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  /**
   * Returns true (and resets) if any fallout bit flipped since the last call.
   * Checked by the renderer each frame to (re)activate heat decay.
   */
  consumeFalloutTouched(): boolean {
    const touched = this.falloutTouched;
    this.falloutTouched = false;
    return touched;
  }

  // ---------------------------------------------------------------------------
  // GPU flush + draw
  // ---------------------------------------------------------------------------

  /**
   * Flush tile texture to GPU early (before heat update reads it).
   * Return value lets the renderer decide what downstream invalidation is
   * needed — full uploads require a full border recompute, scatter uploads
   * already pushed per-tile border patches via `borderPatchConsumer`.
   */
  flushTileTexture(): "none" | "full" | "scatter" {
    if (!this.tilesDirty) return "none";
    const gl = this.gl;

    if (this.fullUploadPending) {
      // Full upload (first tick, seek, replay full frame, etc.) — supersedes
      // any queued scatter patches.
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        this.mapW,
        this.mapH,
        gl.RED_INTEGER,
        gl.UNSIGNED_SHORT,
        this.cpuTileState,
      );
      this.scatter.clear();
      this.fullUploadPending = false;
      this.tilesDirty = false;
      return "full";
    }
    if (this.scatter.count > 0) {
      // Per-frame patches — scatter via FBO + POINTS draw. Constant cost in
      // patch count regardless of spatial distribution.
      this.scatter.flush();
      this.tilesDirty = false;
      return "scatter";
    }

    this.tilesDirty = false;
    return "none";
  }

  setAltView(active: boolean): void {
    this.altView = active;
  }

  /**
   * Update the skin atlas texture handle. Called once at game start after
   * the renderer learns the locked-in skin URL set.
   */
  setSkinAtlas(tex: WebGLTexture): void {
    this.skinAtlasTex = tex;
  }

  /** Whether this game has teams (controls skin tinting). */
  setTeamMode(isTeamMode: boolean): void {
    this.isTeamMode = isTeamMode;
  }

  /** Set the hovered player's smallID for territory-fill brightening (0 = off). */
  setHighlightOwner(ownerID: number): void {
    this.highlightOwner = ownerID;
  }

  /** Defense-coverage texture (R8) — darkens the fill on defended tiles. */
  setDefenseCoverageTex(tex: WebGLTexture): void {
    this.defenseCoverageTex = tex;
  }

  /** Border flags (RGBA8) — used to skip the defense darken on border tiles. */
  setBorderTex(tex: WebGLTexture): void {
    this.borderTex = tex;
  }

  setHeatTex(tex: WebGLTexture): void {
    this.heatTex = tex;
  }

  setPaintTex(tex: WebGLTexture): void {
    this.paintTex = tex;
  }

  /** Affiliation palette (row 0 = border/relation colors) for the alt-view fill. */
  setAffiliationTex(tex: WebGLTexture): void {
    this.affiliationTex = tex;
  }

  /** Draw territory fill + stale-nuke ground. Blending must be enabled by caller. */
  draw(cameraMatrix: Float32Array, seasons: Seasons): void {
    this.flushTileTexture();

    const gl = this.gl;
    const mo = this.settings.mapOverlay;

    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMatrix);
    gl.uniform2f(this.uMapSize, this.mapW, this.mapH);
    gl.uniform1i(this.uAltView, this.altView ? 1 : 0);
    gl.uniform1f(this.uStaleNukeBase, mo.staleNukeBase);
    gl.uniform1f(this.uStaleNukeVariation, mo.staleNukeVariation);
    gl.uniform1f(this.uStaleNukeAlpha, mo.staleNukeAlpha);
    gl.uniform3f(
      this.uStaleNukeColor,
      mo.staleNukeR,
      mo.staleNukeG,
      mo.staleNukeB,
    );
    gl.uniform1ui(this.uHighlightOwner, this.highlightOwner);
    gl.uniform1f(this.uHighlightBrighten, mo.highlightFillBrighten);
    gl.uniform1i(
      this.uShowPatterns,
      this.settings.passEnabled.territoryPatterns ? 1 : 0,
    );
    gl.uniform1i(this.uIsTeamMode, this.isTeamMode ? 1 : 0);
    gl.uniform1f(this.uDefenseDarken, mo.territoryDefenseDarken);
    gl.uniform1f(this.uSaturation, mo.territorySaturation);
    gl.uniform1f(this.uTerritoryAlpha, mo.territoryAlpha);
    gl.uniform1f(this.uAltFillAlpha, this.settings.altView.fillAlpha);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tileTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.patternMetaTex);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.patternDataTex);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.skinAtlasTex);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.skinLayerTex);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.skinAnchorTex);
    if (this.defenseCoverageTex) {
      gl.activeTexture(gl.TEXTURE7);
      gl.bindTexture(gl.TEXTURE_2D, this.defenseCoverageTex);
    }
    if (this.borderTex) {
      gl.activeTexture(gl.TEXTURE8);
      gl.bindTexture(gl.TEXTURE_2D, this.borderTex);
    }
    if (this.affiliationTex) {
      gl.activeTexture(gl.TEXTURE9);
      gl.bindTexture(gl.TEXTURE_2D, this.affiliationTex);
    }

    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, this.heatTex ?? this.paletteTex);
    gl.activeTexture(gl.TEXTURE11);
    gl.bindTexture(gl.TEXTURE_2D, this.paintTex ?? this.paletteTex);
    setSeasons(gl, this.seasonUniforms, seasons);
    gl.uniform1f(
      this.uSeconds,
      ((performance.now() - this.startTime) / 1000) % 3600,
    );

    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    gl.deleteVertexArray(this.vao);
    this.scatter.dispose();
    // tileTex, paletteTex, patternMetaTex, patternDataTex owned by GPUResources / renderer
  }
}
