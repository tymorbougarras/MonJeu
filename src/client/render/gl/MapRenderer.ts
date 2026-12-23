/**
 * MapRenderer — public facade for the WebGL map renderer.
 *
 * Wraps GPURenderer as a private implementation detail and survives WebGL
 * context loss: when the context is lost the renderer is disposed, and on
 * restore a fresh GPURenderer is created and `onContextRestored` fires so
 * the owner can re-upload all simulation state.
 *
 * This is a pure data sink. Input handling lives in InputHandler/EventBus;
 * camera state is pushed in each frame via setCameraState. Consumers only
 * touch MapRenderer — they never import GPURenderer or Camera.
 */

import {
  ARMY_FIELD_CELL,
  type ArmyPullUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type { MapLayer } from "@sovnation/engine-api/game/MapFiles";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import type { KnownWays } from "../../view/MotionPlanResolver";
import type { GunSquare } from "../frame/derive/GunWaters";
import type { LaidRail } from "../frame/RailroadCache";
import type { SpiralRibbon } from "../frame/SpiralTrails";
import type {
  AttackRingInput,
  BonusEvent,
  ConquestFx,
  DeadUnitFx,
  EliminationFx,
  GhostPreviewData,
  FamousShip,
  MemorialVisual,
  WonderVisual,
  InfluenceVisual,
  WorldEventVisual,
  BridgePlan,
  RegionMask,
  CoastalBatteryVisual,
  NameEntry,
  NukeTelegraphData,
  NukeTrajectoryData,
  PlayerState,
  PlayerStatic,
  PlayerStatusData,
  RendererConfig,
  TerrainRect,
  UnitState,
  VictoryFx,
} from "../types";
import type { CrossingNews } from "./effects/iceMarch";
import type { SceneName } from "./effects/scenes";
import type { GlobePose } from "./globe/GlobeMotion";
import type { NatureSeen } from "./nature/NatureAt";
import { ArmyTintState } from "./passes/ArmyTint";
import type { EffectLevel } from "./passes/EffectsPass";
import type { GunLayer } from "./passes/GunWatersPass";
import type { SpawnCenter } from "./passes/SpawnOverlayPass";
import type { AttackTroopLabel, MapTitle } from "./passes/WorldTextPass";
import type { Zone } from "./passes/ZonePass";
import type { Sighting } from "./places/Beasts";
import type { Standing } from "./places/Plan";
import { Ravages } from "./places/Ravages";
import { type GpuInfo, GPURenderer } from "./Renderer";
import type { RenderSettings } from "./RenderSettings";
import type { SeaSeen } from "./sea/SeaAt";
import type { SeasonPicture } from "./seasons/Picture";
import type { CalledSky } from "./sky/Called";
import type { SkyAt, SkyInView, Strike } from "./sky/Weather";
import type { Trace } from "./traces/WarScars";
import { setRenderScale } from "./utils/Dpr";

/** A context loss and what came of it, for telemetry. */
export type GLContextEvent =
  | {
      kind: "lost";
      /** Losses on this canvas so far, this one included. */
      lossCount: number;
      /** How long the lost renderer had been running. */
      rendererAgeMs: number;
      /** Estimated GPU memory the renderer held when the context went. */
      gpuBytes: number;
      gpuPeakBytes: number;
    }
  | { kind: "restored"; lossCount: number; restoreMs: number }
  | {
      kind: "restore_failed";
      lossCount: number;
      restoreMs: number;
      error: unknown;
    };

/** What the map's drawing gives up on a PC that can't keep up. */
export interface MapDrawQuality {
  /** Share of the screen's own resolution, each way. */
  readonly scale: number;
  /** Day, night and the fallout's glow. */
  readonly lights: boolean;
  /** Sparks, smoke, clouds, countryside: how much. */
  readonly effects: EffectLevel;
}

/** A frame that takes longer than this to come isn't coming. */
const PICTURE_WAIT_MS = 2000;

export class MapRenderer {
  private renderer: GPURenderer | null = null;
  private resizeObs: ResizeObserver | null = null;
  // Stored layer data for context-restore re-creation.
  private storedLayers: MapLayer[] = [];
  private storedLayerImages: Map<string, ImageBitmap> = new Map();
  // Layer state that survives context loss (GPU textures do not).
  private layerVisibility = new Map<string, boolean>();
  private layerAlpha = new Map<string, number>();
  private layerDestroyedMasks = new Map<string, Uint8Array>();

  /**
   * Called after a lost WebGL context is restored and the renderer has been
   * recreated. The owner must re-upload all simulation state (textures and
   * geometry are gone).
   */
  onContextRestored: (() => void) | null = null;

  /** Called on every context loss, restore and failed restore. */
  onContextEvent: ((event: GLContextEvent) => void) | null = null;

  private quality: MapDrawQuality = {
    scale: 1,
    lights: true,
    effects: "full",
  };
  private lossCount = 0;
  private lostAt = 0;
  /** Lets the context go and gets it back, while the player asked for it. */
  private refreshing: WEBGL_lose_context | null = null;
  private rendererStartedAt = 0;
  /** SovNation: what war has done to the houses, for the saves too. */
  readonly ravages: Ravages;
  // Kept past a loss, when there is no renderer to ask.
  private lastGpu: GpuInfo | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private header: RendererConfig,
    // Called (not stored) whenever terrain bytes are needed — initial bake
    // and every context restore. Regenerating on demand avoids retaining a
    // map-sized buffer for the rare restore path.
    private terrainSource: () => Uint8Array,
    private paletteData: Float32Array,
    private config: Config,
    // Resolved render settings (defaults + overrides). Held so the same object
    // is re-used when a GPURenderer is recreated after a context restore,
    // preserving any user overrides that were applied to it.
    private settings: RenderSettings,
    private raf?: typeof requestAnimationFrame,
    private caf?: typeof cancelAnimationFrame,
  ) {
    this.ravages = new Ravages(header.mapWidth, header.mapHeight);
    this.initRenderer();

    this.resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) this.renderer?.resize(width, height);
      }
    });
    this.resizeObs.observe(canvas);

    canvas.addEventListener("webglcontextlost", this.handleContextLost, false);
    canvas.addEventListener(
      "webglcontextrestored",
      this.handleContextRestored,
      false,
    );
  }

  private initRenderer = () => {
    // The lost context's objects went with it; count the new renderer's from
    // zero. Same context object, so the same tracker.
    this.lastGpu?.memory.reset();
    this.renderer = new GPURenderer(
      this.canvas,
      this.header,
      this.terrainSource,
      this.paletteData,
      this.config,
      this.settings,
      this.raf,
      this.caf,
    );

    this.lastGpu = this.renderer.gpu;
    this.rendererStartedAt = performance.now();
    // A restored context gets a new renderer: give it the climate again.
    this.renderer.setPolarClimate(this.polar);
    this.renderer.setWonders(this.wonders);
    this.renderer.setInfluences(this.influences);
    if (this.seasonPicture !== null) {
      this.renderer.setSeasonPicture(this.seasonPicture);
    }
    this.renderer.setMemorials(this.memorials);
    this.renderer.setRavages(this.ravages);
    this.renderer.onLightning(this.thunder);
    this.renderer.setSeeAll(this.seeAll);
    if (this.armyTint !== null) this.renderer.setArmyTint(this.armyTint);
    for (const [layer, squares] of this.litGuns) {
      this.renderer.updateGunWaters(layer, [...squares.values()]);
    }
    for (const tell of this.kept.values()) tell(this.renderer);

    this.applyQuality();
  };

  /**
   * What stays on until told otherwise (a view, a circle, the country under
   * the pointer), by setter: whoever set it says it once, and a restored
   * context gets a new renderer.
   */
  private readonly kept = new Map<string, (to: GPURenderer) => void>();

  private keep(what: string, tell: (to: GPURenderer) => void): void {
    this.kept.set(what, tell);
    if (this.renderer !== null) tell(this.renderer);
  }

  setQuality(quality: MapDrawQuality): void {
    this.quality = quality;
    this.applyQuality();
  }

  private applyQuality(): void {
    setRenderScale(this.quality.scale);
    this.renderer?.setLights(this.quality.lights);
    this.renderer?.setEffects(this.quality.effects);
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width > 0) this.renderer?.resize(rect.width, rect.height);
  }

  /**
   * Draws the whole map again from nothing, for a picture that went wrong: the
   * context is let go then asked back, by the road a real loss takes. False
   * where the browser can't, or while the map is already on its way back.
   */
  refresh(): boolean {
    if (this.renderer === null || this.refreshing !== null) return false;
    const context = this.canvas
      .getContext("webgl2")
      ?.getExtension("WEBGL_lose_context");
    if (!context) return false;
    this.refreshing = context;
    context.loseContext();
    return true;
  }

  private handleContextLost = (e: Event) => {
    // preventDefault is what asks the browser to restore the context. Disposal
    // must then leave the context alone: calling loseContext() re-loses it
    // *manually*, which switches Chromium to manual recovery, so
    // webglcontextrestored never arrives and the map stays blank for the rest
    // of the session under a HUD that carries on updating.
    e.preventDefault();
    this.lostAt = performance.now();
    // Let go on purpose: it doesn't come back by itself either, and only once
    // this event is over. Nothing broke, so the monitor hears nothing.
    const asked = this.refreshing;
    if (asked !== null) {
      setTimeout(() => asked.restoreContext(), 0);
    } else {
      console.warn("[Renderer] WebGL context lost — awaiting restore");
      this.lossCount++;
      this.emitContextEvent({
        kind: "lost",
        lossCount: this.lossCount,
        rendererAgeMs: Math.round(this.lostAt - this.rendererStartedAt),
        gpuBytes: this.lastGpu?.memory.bytes ?? 0,
        gpuPeakBytes: this.lastGpu?.memory.peakBytes ?? 0,
      });
    }
    if (this.renderer) {
      this.renderer.dispose({ releaseContext: false });
      this.renderer = null;
    }
  };

  private handleContextRestored = () => {
    const asked = this.refreshing !== null;
    this.refreshing = null;
    if (!asked) console.warn("[Renderer] WebGL context restored");
    try {
      this.initRenderer();
    } catch (err) {
      // Chromium turns hardware acceleration off after repeated GPU-process
      // crashes, so the re-acquired context can come back software-only and
      // initGL rejects it. Nothing left to do but leave the map blank —
      // without this the throw escapes the event handler unlogged.
      this.renderer = null;
      console.error("[Renderer] context restore failed", err);
      this.emitContextEvent({
        kind: "restore_failed",
        lossCount: this.lossCount,
        restoreMs: Math.round(performance.now() - this.lostAt),
        error: err,
      });
      return;
    }
    // A map layer whose program fails to build must not stop the owner's
    // re-upload, and either failure makes this restore a failed one.
    let failure: unknown = null;
    try {
      this.restoreMapLayers();
    } catch (err) {
      failure = err;
      console.error("[Renderer] map layer restore failed", err);
    }
    try {
      this.onContextRestored?.();
    } catch (err) {
      failure ??= err;
      console.error("[Renderer] state re-upload after restore failed", err);
    }
    if (asked && failure === null) return;
    const restoreMs = Math.round(performance.now() - this.lostAt);
    this.emitContextEvent(
      failure === null
        ? { kind: "restored", lossCount: this.lossCount, restoreMs }
        : {
            kind: "restore_failed",
            lossCount: this.lossCount,
            restoreMs,
            error: failure,
          },
    );
  };

  private restoreMapLayers(): void {
    if (this.storedLayers.length === 0 || this.storedLayerImages.size === 0) {
      return;
    }
    this.renderer?.setMapLayers(this.storedLayers, this.storedLayerImages);
    for (const [id, vis] of this.layerVisibility) {
      this.renderer?.setLayerVisible(id, vis);
    }
    for (const [id, alpha] of this.layerAlpha) {
      this.renderer?.setLayerAlpha(id, alpha);
    }
    for (const [id, mask] of this.layerDestroyedMasks) {
      this.renderer?.setLayerDestroyedMask(id, mask);
    }
  }

  /**
   * Set when the context is hardware-accelerated but its MAX_TEXTURE_SIZE is
   * below what the game needs (fingerprinting protection, #4357). The game
   * runs, but the map may render with black areas — the owner should warn.
   */
  get glLimited(): { renderer: string; maxTextureSize: number } | null {
    return this.renderer?.glLimited ?? null;
  }

  /** The GPU in use, or the last one when the context is lost. */
  get gpu(): GpuInfo | null {
    return this.renderer?.gpu ?? this.lastGpu;
  }

  /** What stands at that point of the map (tiles, and parts of them), as it is
   *  drawn now: a house and what war did to it, a building, a mill. */
  standingAt(x: number, y: number): Standing | null {
    return this.renderer?.standingAt(x, y) ?? null;
  }

  /** The building whose token or picture is there, by its id. */
  buildingAt(x: number, y: number): number | null {
    return this.renderer?.buildingAt(x, y) ?? null;
  }

  /** The animal drawn there, or at most `within` tiles away. */
  beastAt(x: number, y: number, within: number): Sighting | null {
    return this.renderer?.beastAt(x, y, within) ?? null;
  }

  /** What the sky does over a tile, as it is drawn. */
  skyAt(x: number, y: number): SkyAt | null {
    return this.renderer?.skyAt(x, y) ?? null;
  }

  /** What a war has left on a tile. */
  traceAt(x: number, y: number): Trace | null {
    return this.renderer?.traceAt(x, y) ?? null;
  }

  /** What grows at that point, and what war left of it: a tree, a bush, bare
   *  ground (nature/NatureAt.ts). Null at sea, or on another map than Earth. */
  natureAt(x: number, y: number): NatureSeen | null {
    return this.renderer?.natureAt(x, y) ?? null;
  }

  /** What lives or lies at that point of the water, as it is drawn, and what
   *  the war left of it: a turtle, a reef, a wreck (sea/SeaAt.ts). */
  seaAt(x: number, y: number): SeaSeen | null {
    return this.renderer?.seaAt(x, y) ?? null;
  }

  /** Where a unit that moves is drawn now, in tiles; null if it is not. */
  drawnAt(unitID: number): { x: number; y: number } | null {
    return this.renderer?.drawnAt(unitID) ?? null;
  }

  get contextLossCount(): number {
    return this.lossCount;
  }

  private emitContextEvent(event: GLContextEvent): void {
    try {
      this.onContextEvent?.(event);
    } catch (err) {
      // A telemetry listener must not stop the restore path.
      console.error("[Renderer] context event listener failed", err);
    }
  }

  // ---- Camera ----

  setCameraState(x: number, y: number, z: number): void {
    this.renderer?.setCameraState(x, y, z);
  }

  /** The globe to show, in canvas pixels; null for the flat map alone. */
  setGlobe(pose: GlobePose | null): void {
    this.renderer?.setGlobe(pose);
  }

  /** Builds the globe ahead of its first use. */
  prepareGlobe(): void {
    this.renderer?.prepareGlobe();
  }

  // ---- Data upload ----

  uploadLiveDelta(
    tileState: Uint16Array,
    changedTiles: readonly number[],
  ): void {
    this.renderer?.uploadLiveDelta(tileState, changedTiles);
  }
  /** Drain all territory drip buckets immediately (used for offline exports and snapshot draws). */
  flushTileDrip(): void {
    this.renderer?.flushTileDrip();
  }

  /** Forward live trail delta (dirty rows or changed tiles) to the GPU renderer. */
  uploadLiveTrailDelta(
    trailState: Uint16Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    changedTiles?: readonly number[],
  ): void {
    this.renderer?.uploadLiveTrailDelta(
      trailState,
      dirtyRowMin,
      dirtyRowMax,
      changedTiles,
    );
  }
  /** Upload full tile + trail state without resetting bloom (for live play). */
  uploadTileAndTrailState(
    tileState: Uint16Array,
    trailState: Uint16Array,
  ): void {
    this.renderer?.uploadTileAndTrailState(tileState, trailState);
  }
  updateSpiralRibbons(ribbons: readonly SpiralRibbon[]): void {
    this.renderer?.updateSpiralRibbons(ribbons);
  }
  updatePalette(paletteData: Float32Array): void {
    this.renderer?.updatePalette(paletteData);
  }
  updateEffectPalette(effectData: Float32Array): void {
    this.renderer?.updateEffectPalette(effectData);
  }
  addPlayers(
    players: PlayerStatic[],
    paletteData: Float32Array,
    patternMeta: Float32Array,
    patternData: Uint8Array,
  ): void {
    this.renderer?.addPlayers(players, paletteData, patternMeta, patternData);
  }
  updatePlayerCosmetics(
    players: PlayerStatic[],
    paletteData: Float32Array,
    patternMeta: Float32Array,
    patternData: Uint8Array,
  ): void {
    this.renderer?.updatePlayerCosmetics(
      players,
      paletteData,
      patternMeta,
      patternData,
    );
  }
  setPlayerSkin(smallID: number, url: string | null): void {
    this.renderer?.setPlayerSkin(smallID, url);
  }
  initSkinAtlas(urls: readonly string[]): void {
    this.renderer?.initSkinAtlas(urls);
  }
  setPlayerSpawn(smallID: number, x: number, y: number): void {
    this.renderer?.setPlayerSpawn(smallID, x, y);
  }
  uploadRailroadState(
    data: Uint8Array,
    rails: ReadonlyMap<number, LaidRail>,
    dirtyRowMin?: number,
    dirtyRowMax?: number,
  ): void {
    this.renderer?.uploadRailroadState(data, rails, dirtyRowMin, dirtyRowMax);
  }
  planTraffic(
    units: Map<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void {
    this.renderer?.planTraffic(units, gameTick, ways);
  }
  leaveThreads(): void {
    this.renderer?.leaveThreads();
  }
  updateUnits(
    units: Map<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void {
    this.renderer?.updateUnits(units, gameTick, ways);
  }
  playEffects(units: Map<number, UnitState>, gameTick: number): void {
    this.renderer?.playEffects(units, gameTick);
  }
  followUnits(units: Map<number, UnitState>, gameTick: number): void {
    this.renderer?.followUnits(units, gameTick);
  }
  updateNames(
    names: Map<string, NameEntry>,
    players: Map<number, PlayerState>,
    snap: boolean,
    statusData?: Map<number, PlayerStatusData>,
  ): void {
    this.renderer?.updateNames(names, players, snap, statusData);
  }
  refreshNames(displayNames: Map<string, string>): void {
    this.renderer?.refreshNames(displayNames);
  }
  updateRelations(data: Uint8Array, size: number): void {
    this.renderer?.updateRelations(data, size);
  }
  setWars(wars: ReadonlySet<number>): void {
    this.renderer?.setWars(wars);
  }

  updateStructures(units: Map<number, UnitState>): void {
    this.renderer?.updateStructures(units);
  }
  spreadPins(): void {
    this.renderer?.spreadPins();
  }
  updatePlaces(units: Map<number, UnitState>): void {
    this.renderer?.updatePlaces(units);
  }
  applyDeadUnits(deadUnits: DeadUnitFx[]): void {
    this.renderer?.applyDeadUnits(deadUnits);
  }
  applyConquestEvents(events: ConquestFx[]): void {
    this.renderer?.applyConquestEvents(events);
  }
  setAttackTroopLabels(labels: AttackTroopLabel[]): void {
    this.renderer?.setAttackTroopLabels(labels);
  }
  applyGreatMoments(
    eliminations: readonly EliminationFx[],
    victories: readonly VictoryFx[],
  ): void {
    this.renderer?.applyGreatMoments(eliminations, victories);
  }
  applyBonusEvents(events: BonusEvent[]): void {
    this.renderer?.applyBonusEvents(events);
  }
  triggerBlockedFlash(tileX: number, tileY: number): void {
    this.renderer?.triggerBlockedFlash(tileX, tileY);
  }
  applyRailroadDust(tileRefs: number[]): void {
    this.renderer?.applyRailroadDust(tileRefs);
  }
  /**
   * Refresh terrain texels whose underlying terrain byte changed (water
   * nukes). Each rect's bytes are stored row-major, concatenated in `bytes`
   * in rect order.
   */
  applyTerrainRects(rects: readonly TerrainRect[], bytes: Uint8Array): void {
    this.renderer?.applyTerrainRects(rects, bytes);
  }

  /** Rebuild the terrain texture from current settings (e.g. ocean color). */
  rebuildTerrain(): void {
    this.renderer?.rebuildTerrain();
  }
  updateAttackRings(rings: AttackRingInput[]): void {
    this.renderer?.updateAttackRings(rings);
  }

  /** Update ghost structure preview (build-mode visualization). null = clear. */
  updateGhostPreview(data: GhostPreviewData | null): void {
    this.keep("updateGhostPreview", (r) => r.updateGhostPreview(data));
  }

  /** SovNation resource regions to light during placement. */
  setRegionHighlights(mask: RegionMask | null): void {
    this.keep("setRegionHighlights", (r) => r.setRegionHighlights(mask));
  }

  setFrontHover(mask: RegionMask | null): void {
    this.keep("setFrontHover", (r) => r.setFrontHover(mask));
  }

  /** SovNation: the military bridge a click would build. */
  setBridgePlan(plan: BridgePlan | null): void {
    this.keep("setBridgePlan", (r) => r.setBridgePlan(plan));
  }

  /** SovNation: how far what is asked about reaches, and an armed order. */
  setZones(
    layer: "reach" | "aim" | "eyes" | "tool" | "fleet",
    zones: readonly Zone[],
  ): void {
    this.keep(`setZones ${layer}`, (r) => r.setZones(layer, zones));
  }

  private seeAll = false;

  /** SovNation: everybody's submarines show (the solo test panel). */
  setSeeAll(on: boolean): void {
    this.seeAll = on;
    this.renderer?.setSeeAll(on);
  }

  /** SovNation: one effect of the game, on demand (the test panel's gallery). */
  playScene(name: SceneName, x: number, y: number, owner: number): void {
    this.renderer?.playScene(name, x, y, owner);
  }

  /** SovNation: weather on demand over that place (the same gallery). */
  callSky(kind: CalledSky, x: number, y: number): void {
    this.renderer?.callSky(kind, x, y);
  }

  /**
   * SovNation: a picture of the map as it is on screen, `width` pixels wide
   * at most. Null when nothing gets drawn (a lost context, a hidden tab).
   */
  takePicture(width: number): Promise<HTMLCanvasElement | null> {
    return new Promise((resolve) => {
      if (this.renderer === null) return resolve(null);
      const late = setTimeout(() => resolve(null), PICTURE_WAIT_MS);
      this.renderer.onceDrawn((canvas) => {
        clearTimeout(late);
        const scale = Math.min(1, width / canvas.width);
        const picture = document.createElement("canvas");
        picture.width = Math.max(1, Math.round(canvas.width * scale));
        picture.height = Math.max(1, Math.round(canvas.height * scale));
        const ctx = picture.getContext("2d");
        if (ctx === null) return resolve(null);
        ctx.drawImage(canvas, 0, 0, picture.width, picture.height);
        resolve(picture);
      });
    });
  }

  /** SovNation: the whole map, `w` pixels wide, for the film of the game: the
   *  ground alone, or the countries on it. Null without a graphics context. */
  wholeMap(
    w: number,
    h: number,
    what: "ground" | "countries",
  ): ImageData | null {
    return this.renderer?.wholeMap(w, h, what) ?? null;
  }

  /** SovNation: no picture of the map while the film of the game covers it. */
  setResting(on: boolean): void {
    this.keep("setResting", (r) => r.setResting(on));
  }

  /** SovNation world events to animate on the map. */
  private polar = false;
  private wonders: readonly WonderVisual[] = [];
  private memorials: readonly MemorialVisual[] = [];

  setCoastalBatteries(batteries: readonly CoastalBatteryVisual[]): void {
    this.keep("setCoastalBatteries", (r) => r.setCoastalBatteries(batteries));
  }

  /** The coasts lit for someone who asks: whoever lights them only tells what
   *  changes, and a restored context gets a new renderer. */
  private readonly litGuns = new Map<GunLayer, Map<string, GunSquare>>();

  /** SovNation: the squares of water under a coast's guns that changed. */
  updateGunWaters(layer: GunLayer, squares: readonly GunSquare[]): void {
    if (layer !== "guns") {
      let lit = this.litGuns.get(layer);
      if (lit === undefined) this.litGuns.set(layer, (lit = new Map()));
      for (const square of squares) {
        const key = `${square.x},${square.y}`;
        if (square.tiles === null) lit.delete(key);
        else lit.set(key, square);
      }
    }
    this.renderer?.updateGunWaters(layer, squares);
  }

  /** SovNation: where the player's ships are and go, which wakes the water
   *  under a coast's guns. */
  setGunShips(ships: readonly number[]): void {
    this.keep("setGunShips", (r) => r.setGunShips(ships));
  }

  /** SovNation: where the player is about to send a ship, which wakes it too. */
  setGunAim(at: { x: number; y: number } | null): void {
    this.keep("setGunAim", (r) => r.setGunAim(at));
  }

  setPolarClimate(polar: boolean): void {
    this.polar = polar;
    this.renderer?.setPolarClimate(polar);
  }

  setWorldEvents(events: readonly WorldEventVisual[]): void {
    this.keep("setWorldEvents", (r) => r.setWorldEvents(events));
  }

  private seasonPicture: SeasonPicture | null = null;

  /** SovNation: storms, floods, fires and the like, all of them. */
  setSeasonPicture(picture: SeasonPicture): void {
    this.seasonPicture = picture;
    this.renderer?.setSeasonPicture(picture);
  }

  private influences: readonly InfluenceVisual[] = [];

  /** SovNation: the influences under way, and those that have just ended. */
  setInfluences(influences: readonly InfluenceVisual[]): void {
    this.influences = influences;
    this.renderer?.setInfluences(influences);
  }

  /** SovNation: the stones of the named battles, all of them. */
  setMemorials(stones: readonly MemorialVisual[]): void {
    this.memorials = stones.map((s) => ({ ...s, fresh: false }));
    this.renderer?.setMemorials(stones);
  }

  /** SovNation: the name of a battle over its place, for a moment. */
  showTitle(title: MapTitle): void {
    this.renderer?.showTitle(title);
  }

  /** SovNation: the name and the marks of the ship asked about, or none. */
  setFamousShip(ship: FamousShip | null): void {
    this.keep("setFamousShip", (r) => r.setFamousShip(ship));
  }

  /** SovNation: the wonders of the world, with who has each. */
  setWonders(wonders: readonly WonderVisual[]): void {
    this.wonders = wonders;
    this.renderer?.setWonders(wonders);
  }

  /**
   * SovNation: the rain, the snow and the storm on the screen now, each 0..1;
   * null when no sky is drawn (the globe, a small PC, reduced motion).
   */
  skyInView(): SkyInView | null {
    return this.renderer?.skyInView() ?? null;
  }

  private readonly lightning = new Set<(strike: Strike) => void>();
  private readonly thunder = (strike: Strike) => {
    for (const listener of this.lightning) listener(strike);
  };

  /** Told of each flash as it is drawn. Gives back what stops it. */
  onLightning(listener: (strike: Strike) => void): () => void {
    this.lightning.add(listener);
    return () => this.lightning.delete(listener);
  }

  // ---- Nuke UI ----

  /** Update nuke trajectory preview arc. null = hide. */
  updateNukeTrajectory(data: NukeTrajectoryData | null): void {
    this.keep("updateNukeTrajectory", (r) => r.updateNukeTrajectory(data));
  }

  /** Update in-flight nuke target telegraph circles. */
  updateNukeTelegraphs(data: NukeTelegraphData[]): void {
    this.renderer?.updateNukeTelegraphs(data);
  }

  /** Update spawn phase overlay (tile highlights + breathing rings). */
  updateSpawnOverlay(inSpawnPhase: boolean, centers: SpawnCenter[]): void {
    this.renderer?.updateSpawnOverlay(inSpawnPhase, centers);
  }

  /** Set the small-player glow set (1 byte per owner smallID), or null = off. */
  updateSmallPlayerGlow(set: Uint8Array | null): void {
    this.renderer?.updateSmallPlayerGlow(set);
  }

  // ---- Map layers ----

  /** Set up map-layer passes from the loaded layer data. */
  setMapLayers(layers: MapLayer[], images: Map<string, ImageBitmap>): void {
    this.storedLayers = layers;
    this.storedLayerImages = images;
    this.renderer?.setMapLayers(layers, images);
    // The images can arrive after nukes have hit (a replay seeks ahead
    // while they load), and the new layer passes start undamaged.
    for (const [id, mask] of this.layerDestroyedMasks) {
      this.renderer?.setLayerDestroyedMask(id, mask);
    }
  }

  /** Toggle visibility of a single map layer. */
  setLayerVisible(layerId: string, visible: boolean): void {
    this.layerVisibility.set(layerId, visible);
    this.renderer?.setLayerVisible(layerId, visible);
  }

  /** Set the alpha multiplier for a single map layer (0–1). */
  setLayerAlpha(layerId: string, alpha: number): void {
    this.layerAlpha.set(layerId, alpha);
    this.renderer?.setLayerAlpha(layerId, alpha);
  }

  /** Batch-mark tiles as destroyed for a nukeable layer. */
  markLayerTilesDestroyed(layerId: string, tileIndices: number[]): void {
    // Accumulate into the CPU-side mask for context-restore.
    let mask = this.layerDestroyedMasks.get(layerId);
    if (!mask) {
      mask = new Uint8Array(this.header.mapWidth * this.header.mapHeight);
      this.layerDestroyedMasks.set(layerId, mask);
    }
    for (const t of tileIndices) {
      if (t >= 0 && t < mask.length) mask[t] = 1;
    }
    this.renderer?.markLayerTilesDestroyed(layerId, tileIndices);
  }

  /** Bulk-update the destroyed mask for a nukeable layer. */
  setLayerDestroyedMask(layerId: string, mask: Uint8Array): void {
    // Copied into the mask kept for context restore, which a replay's
    // seeks reuse rather than allocating a map-sized array each time.
    const kept = this.layerDestroyedMasks.get(layerId);
    if (kept?.length === mask.length) kept.set(mask);
    else this.layerDestroyedMasks.set(layerId, new Uint8Array(mask));
    this.renderer?.setLayerDestroyedMask(layerId, mask);
  }

  // ---- Selection box ----

  /** Set multiple selected units (multi-select). Pass [] to clear. */
  /** SovNation living army: what the troop field drawn as tint holds. */
  private armyTint: ArmyTintState | null = null;
  private armyFocus = { mine: 0, on: false };

  /** SovNation: G held down (or let go): my army lights up on the map. */
  setArmyFocus(mine: number, on: boolean): void {
    this.armyFocus = { mine, on };
    this.armyTint?.setFocus(mine, on, performance.now());
  }

  /** SovNation living army: a field step (engine ArmyFieldUpdate). */
  applyArmyField(
    tick: number,
    stepTicks: number,
    owners: readonly number[],
    cells: readonly number[],
    values: readonly number[],
  ): void {
    this.army().applyStep(tick, stepTicks, owners, cells, values);
  }

  /** SovNation key G: a tick of the troops it moves (ArmyPullUpdate). */
  applyArmyPull(
    u: ArmyPullUpdate,
    ownerAt: (tile: number) => number,
    landOf: (owner: number) => number,
  ): void {
    const army = this.army();
    const now = performance.now();
    army.applyPull(
      u.tick,
      u.owner,
      u.cells,
      u.values,
      u.flow,
      u.done,
      now,
      u.left,
    );
    const w = this.header.mapWidth;
    const x = (t: number) => (t % w) + 0.5;
    const y = (t: number) => Math.floor(t / w) + 0.5;
    if (u.owner === this.armyFocus.mine) {
      const h = u.held;
      if (h !== null) {
        army.gather({
          x: x(h.muster),
          y: y(h.muster),
          over:
            h.strike >= 0 && !h.boat
              ? {
                  x: x(h.at),
                  y: y(h.at),
                  theirs: (a, b) =>
                    h.strike > 0 && this.ownedBy(h.strike, a, b, ownerAt),
                }
              : null,
          share: h.troops / Math.max(1, h.total),
          land: landOf(u.owner),
          called: u.called,
          mine: (a, b) => this.ownedBy(u.owner, a, b, ownerAt),
        });
      } else if (u.done || u.landed.length > 0) {
        // Until then those let go keep on as they were told last.
        army.gather(null);
      }
    }
    for (let i = 0; i + 1 < u.landed.length; i += 2) {
      army.addImpact(x(u.landed[i]), y(u.landed[i]), u.landed[i + 1], now);
    }
  }

  private ownedBy(
    owner: number,
    x: number,
    y: number,
    ownerAt: (tile: number) => number,
  ): boolean {
    const w = this.header.mapWidth;
    if (x < 0 || y < 0 || x >= w || y >= this.header.mapHeight) return false;
    return ownerAt(Math.floor(y) * w + Math.floor(x)) === owner;
  }

  private army(): ArmyTintState {
    if (this.armyTint === null) {
      this.armyTint = new ArmyTintState(
        this.header.mapWidth,
        this.header.mapHeight,
        ARMY_FIELD_CELL,
      );
      this.armyTint.setFocus(
        this.armyFocus.mine,
        this.armyFocus.on,
        performance.now(),
      );
      this.renderer?.setArmyTint(this.armyTint);
      // Dev builds: let in-game audits read the tint the GPU draws.
      if (import.meta.env.DEV) {
        (globalThis as { __sovArmyTint?: ArmyTintState }).__sovArmyTint =
          this.armyTint;
      }
    }
    return this.armyTint;
  }

  /** SovNation living army: a game tick arrived (the tint's clock). */
  armyTick(tick: number): void {
    this.armyTint?.onTick(tick, performance.now());
  }

  /** The ship under the pointer: its health and its rank show. */
  /** SovNation: a bomb or a ship broke the ice there (IceBrokenUpdate). */
  breakIce(cells: Iterable<number>, tile: number, by: string): void {
    this.renderer?.breakIce(cells, tile, by);
  }

  /** SovNation: the earth or the sea hit the houses there, that far. */
  shakeHouses(x: number, y: number, far: number): void {
    this.renderer?.shakeHouses(x, y, far);
  }

  /** SovNation: all the water that cold waves freeze now. */
  setColdIce(cells: ReadonlySet<number>): void {
    this.renderer?.setColdIce(cells);
  }

  /** SovNation: an army goes over the ice on foot, or no longer does. */
  iceCrossing(news: CrossingNews): void {
    this.renderer?.iceCrossing(news);
  }

  /** SovNation: all the ice that is broken now. */
  setBrokenIce(cells: ReadonlySet<number>): void {
    this.renderer?.setBrokenIce(cells);
  }

  setPointedShip(id: number | null): void {
    this.keep("setPointedShip", (r) => r.setPointedShip(id));
  }

  setSelectedUnits(unitIds: readonly number[]): void {
    this.keep("setSelectedUnits", (r) => r.setSelectedUnits(unitIds));
  }

  /** Flash converging-chevron animation at a warship move target. */
  showMoveIndicator(tileX: number, tileY: number, ownerID: number): void {
    this.renderer?.showMoveIndicator(tileX, tileY, ownerID);
  }

  // ---- SAM radius ----

  setSAMAllianceClusters(clusters: Map<number, number>): void {
    this.renderer?.setSAMAllianceClusters(clusters);
  }

  // ---- Other ----

  setLocalPlayerID(id: number): void {
    this.renderer?.setLocalPlayerID(id);
  }
  /** Rail color for the local player (0–1 RGB). */
  setLocalRailColor(r: number, g: number, b: number): void {
    this.renderer?.setLocalRailColor(r, g, b);
  }
  setAltView(active: boolean): void {
    this.keep("setAltView", (r) => r.setAltView(active));
  }
  setGridView(active: boolean): void {
    this.keep("setGridView", (r) => r.setGridView(active));
  }
  setHighlightOwner(ownerID: number): void {
    this.keep("setHighlightOwner", (r) => r.setHighlightOwner(ownerID));
  }
  setMouseWorldPos(x: number, y: number): void {
    this.renderer?.setMouseWorldPos(x, y);
  }
  setHighlightStructureTypes(unitTypes: string[] | null): void {
    this.keep("setHighlightStructureTypes", (r) =>
      r.setHighlightStructureTypes(unitTypes),
    );
  }
  getSettings(): RenderSettings {
    return this.renderer?.getSettings() ?? ({} as RenderSettings);
  }

  // ---- Lifecycle ----

  dispose(): void {
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.onContextRestored = null;
    this.onContextEvent = null;
    this.renderer?.dispose();
    setRenderScale(1);
    this.canvas.removeEventListener("webglcontextlost", this.handleContextLost);
    this.canvas.removeEventListener(
      "webglcontextrestored",
      this.handleContextRestored,
    );
  }
}
