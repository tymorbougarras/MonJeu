/**
 * GPURenderer v2 — normalized render pipeline.
 *
 * Draw order:
 *   DATA SYNC: tile flush → heat update → border compute
 *   BASE PASS (darkened by night): terrain → territory fill + stale-nuke ground
 *   NIGHT COMPOSITE (optional): lightmap → scene × (ambient + lightmap)
 *   FULL BRIGHTNESS (always): borders → railroads → ground units → structures →
 *     structure levels → bars → bloom → trails → missiles → fx → conquest → names
 */

import type { MapLayer } from "@sovnation/engine-api/game/MapFiles";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { ALWAYS_SNOW } from "@sovnation/engine-lib/game/Seasons";
import { currentDa } from "../../sovnation/Da";
import {
  onReducedMotionChange,
  prefersReducedMotion,
} from "../../utilities/ReducedMotion";
import { translateText } from "../../Utils";
import { type KnownWays, NO_WAYS } from "../../view/MotionPlanResolver";
import type { GunSquare } from "../frame/derive/GunWaters";
import type { LaidRail } from "../frame/RailroadCache";
import type { SpiralRibbon } from "../frame/SpiralTrails";
import { unitsOfType, worksAt } from "../frame/UnitStates";
import type {
  AttackRingInput,
  BonusEvent,
  ConquestFx,
  DeadUnitFx,
  EliminationFx,
  GhostPreviewData,
  FamousShip,
  InfluenceVisual,
  MemorialVisual,
  WonderVisual,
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
import {
  NUKE_MAGNITUDES,
  PlayerTypeEnum,
  UT_AIRCRAFT_CARRIER,
  UT_CRUISE_MISSILE,
  UT_DEFENSE_POST,
  UT_WARSHIP,
} from "../types";
import { Camera } from "./Camera";
import { iceOpens } from "./effects/EffectsDirector";
import type { CrossingNews } from "./effects/iceMarch";
import type { Rgb } from "./effects/recipes";
import type { SceneName } from "./effects/scenes";
import type { GlobePose } from "./globe/GlobeMotion";
import { Convoys } from "./influence/convoy";
import { type Area, InfluenceBoard } from "./influence/InfluenceBoard";
import { GLUnavailableError, initGL } from "./initGL";
import { natureAt, type NatureSeen } from "./nature/NatureAt";
import { Sights } from "./nature/Sights";
import type { ArmyTintState } from "./passes/ArmyTint";
import { ArmyTintPass } from "./passes/ArmyTintPass";
import { BarPass } from "./passes/BarPass";
import { BeastsPass } from "./passes/BeastsPass";
import { BorderComputePass } from "./passes/BorderComputePass";
import { BorderStampPass } from "./passes/BorderStampPass";
import { BountyPass } from "./passes/BountyPass";
import { BridgePass } from "./passes/BridgePass";
import { CoastalWallPass } from "./passes/CoastalWallPass";
import { CoordinateGridPass } from "./passes/CoordinateGridPass";
import { CountriesPass } from "./passes/CountriesPass";
import { CrosshairPass } from "./passes/CrosshairPass";
import { DefenseCoveragePass } from "./passes/DefenseCoveragePass";
import { type EffectLevel, EffectsPass } from "./passes/EffectsPass";
import { FalloutBloomPass } from "./passes/FalloutBloomPass";
import { FalloutLightPass } from "./passes/FalloutLightPass";
import { FxPass } from "./passes/fx-pass";
import { GlobePass, type GlobeScene } from "./passes/GlobePass";
import { type GunLayer, GunWatersPass } from "./passes/GunWatersPass";
import { HullMarksPass } from "./passes/HullMarksPass";
import { IceMarchPass } from "./passes/IceMarchPass";
import { InfluencePass } from "./passes/InfluencePass";
import { LightmapPass } from "./passes/LightmapPass";
import { MapLayerPass } from "./passes/MapLayerPass";
import { ALTITUDE, type EarthPictures } from "./passes/MapPaint";
import { MoveIndicatorPass } from "./passes/MoveIndicatorPass";
import { NamePass } from "./passes/name-pass";
import { NaturePass } from "./passes/NaturePass";
import { NightCompositePass } from "./passes/NightCompositePass";
import { NukeTelegraphPass } from "./passes/NukeTelegraphPass";
import { NukeTrajectoryPass } from "./passes/NukeTrajectoryPass";
import { PlacesPass } from "./passes/PlacesPass";
import { PointLightPass } from "./passes/PointLightPass";
import { RailroadPass } from "./passes/RailroadPass";
import { RangeCirclePass } from "./passes/RangeCirclePass";
import { RegionHighlightPass } from "./passes/RegionHighlightPass";
import { RisingPass } from "./passes/RisingPass";
import { SAMRadiusPass } from "./passes/SamRadiusPass";
import { SealPass } from "./passes/SealPass";
import { SeaPass } from "./passes/SeaPass";
import { mudAt, SeasonsPass } from "./passes/SeasonsPass";
import { SelectionBoxPass } from "./passes/SelectionBoxPass";
import { SkinAtlasArray } from "./passes/SkinAtlasArray";
import { SkyPass } from "./passes/SkyPass";
import { SmallPlayerGlowPass } from "./passes/SmallPlayerGlowPass";
import type { SpawnCenter } from "./passes/SpawnOverlayPass";
import { SpawnOverlayPass } from "./passes/SpawnOverlayPass";
import { SpiralRibbonPass } from "./passes/SpiralRibbonPass";
import { StormsPass } from "./passes/StormsPass";
import { StructureLevelPass } from "./passes/StructureLevelPass";
import { StructurePass } from "./passes/StructurePass";
import { TerrainPass } from "./passes/TerrainPass";
import { TerritoryPass } from "./passes/TerritoryPass";
import { TracesPass } from "./passes/TracesPass";
import { TrailPass } from "./passes/TrailPass";
import { UnitPass } from "./passes/UnitPass";
import { WonderPass } from "./passes/WonderPass";
import { WorldEventPass } from "./passes/WorldEventPass";
import { type MapTitle, WorldTextPass } from "./passes/WorldTextPass";
import { type Zone, ZonePass } from "./passes/ZonePass";
import type { Sighting } from "./places/Beasts";
import type { Land, Standing } from "./places/Plan";
import type { Ravages } from "./places/Ravages";
import { styleMap } from "./places/Styles";
import type { RenderSettings } from "./RenderSettings";
import type { SeaSeen } from "./sea/SeaAt";
import type { SeasonPicture } from "./seasons/Picture";
import { Laid } from "./seasons/Soil";
import type { CalledSky } from "./sky/Called";
import type { SkyAt, SkyInView, Strike } from "./sky/Weather";
import { isSeasons } from "./storms/Storms";
import { StudyMap } from "./study/StudyMap";
import { StudyMarks } from "./study/StudyMarks";
import type { Trace } from "./traces/WarScars";
import { placeOf } from "./units/Courses";
import { drawnSize } from "./units/UnitLooks";
import { AffiliationPalette } from "./utils/Affiliation";
import { BorderSquares } from "./utils/BorderSquares";
import {
  EFFECT_PALETTE_BLOCKS,
  getPaletteSize,
  hexToRgb,
  MAX_TRAIL_COLORS,
} from "./utils/ColorUtils";
import { displayDpr, renderDpr, renderScale } from "./utils/Dpr";
import { Frost } from "./utils/Frost";
import {
  createRenderTarget,
  createTexture2D,
  toScreen,
  toTarget,
  type RenderTarget,
} from "./utils/GlUtils";
import { GpuClock } from "./utils/GpuClock";
import { type GpuMemory, trackGpuMemory } from "./utils/GpuMemory";
import {
  createGPUResources,
  disposeGPUResources,
  type GPUResources,
} from "./utils/GpuResources";
import { HeatManager } from "./utils/HeatManager";
import { type Seasons, seasonsAt } from "./utils/Season";
import {
  type DayNightMode,
  isSunHeld,
  lightAt,
  loadDayNightMode,
  sunFor,
} from "./utils/SunPosition";

/** In a terrain byte (GameMapImpl). */
const LAND_BIT = 128;
/** Of the words over the sea: champagne for a gain, red for a loss. */
const PRIZE_COLOR: Rgb = [1, 0.86, 0.5];
const ROBBED_COLOR: Rgb = [1, 0.42, 0.36];
const NOTHING = new Float32Array(0);
const MAGNITUDE_MASK = 31;

/** Ghost types that trigger SAM radius overlay (matches upstream SAMRadiusLayer). */
const SAM_RADIUS_GHOST_TYPES = new Set([
  "Missile Silo",
  "SAM Launcher",
  "City",
  "Atom Bomb",
  "Hydrogen Bomb",
  "EMP Missile",
]);

/** Subset for build-button hover — excludes City/Silo (SAM radii irrelevant). */
const SAM_RADIUS_HIGHLIGHT_TYPES = new Set([
  "SAM Launcher",
  "Atom Bomb",
  "Hydrogen Bomb",
]);

/** How far around a cruise missile the houses feel it, tiles. */
const MISSILE_REACH = 6;

const GRID_VIEW_KEY = "renderer:grid_view_enabled";

/** The GPU behind a renderer, for telemetry. */
export interface GpuInfo {
  /** Unmasked renderer string, "unknown" when the browser hides it. */
  readonly renderer: string;
  readonly maxTextureSize: number;
  readonly memory: GpuMemory;
  /** How long it takes to draw a frame. */
  readonly clock: GpuClock;
}

export class GPURenderer {
  private gl: WebGL2RenderingContext;
  private camera: Camera;
  private res: GPUResources;

  /**
   * Set when the context is hardware-accelerated but its MAX_TEXTURE_SIZE is
   * below what the game needs (fingerprinting protection, #4357). The game
   * runs, but the map may render with black areas — the owner should warn.
   */
  readonly glLimited: { renderer: string; maxTextureSize: number } | null;

  readonly gpu: GpuInfo;

  // Passes
  private terrainPass: TerrainPass;
  private territoryPass: TerritoryPass;
  private trailPass: TrailPass;
  private spiralRibbonPass: SpiralRibbonPass;
  private borderSquares: BorderSquares;
  private borderStampPass: BorderStampPass;
  private borderPass: BorderComputePass;
  private defenseCoveragePass: DefenseCoveragePass;
  private bloomPass: FalloutBloomPass;
  private pointLightPass: PointLightPass;
  private falloutLightPass: FalloutLightPass;
  private lightmapPass: LightmapPass;
  private nightCompositePass: NightCompositePass;
  private structurePass: StructurePass;
  /** The map to study the countries on (Space). */
  private studyMap: StudyMap;
  private studyMarks: StudyMarks;
  private structureLevelPass: StructureLevelPass;
  private unitPass: UnitPass;
  private namePass: NamePass;
  private fxPass: FxPass;
  private rangeCirclePass: RangeCirclePass;
  private worldEventPass: WorldEventPass;
  /** What the countries are under, and what it does to their land. */
  private influences: InfluenceBoard;
  private readonly convoys: Convoys;
  /** Tribes and hired soldiers: no bounty is for them. */
  private readonly unpaid = new Set<number>();
  private influencePass: InfluencePass;
  private bountyPass: BountyPass;
  private iceMarchPass: IceMarchPass;
  private sealPass: SealPass;
  private risingPass: RisingPass;
  private wonderPass: WonderPass;
  private skyPass: SkyPass;
  private tracesPass: TracesPass;
  private seasonsPass: SeasonsPass;
  private stormsPass: StormsPass;
  private countriesPass: CountriesPass;
  private regionHighlightPass: RegionHighlightPass;
  private frontHoverPass: RegionHighlightPass;
  private coastalWallPass: CoastalWallPass;
  private gunWatersPass: GunWatersPass;
  private placesPass: PlacesPass;
  /** What grows; of the Earth only. */
  private naturePass: NaturePass | null = null;
  private readonly sights: Sights;
  private armies: ArmyTintState | null = null;
  private beastsPass: BeastsPass;
  private bridgePass: BridgePass;
  /** What lives and lies in the seas. */
  private readonly seaPass: SeaPass;
  /** Terrain as it stands: whether a tile is land. */
  private readonly terrain: Uint8Array;
  private armyTintPass: ArmyTintPass;
  /** Built when first asked for: only one map is a whole Earth. */
  private globePass: GlobePass | null = null;
  private globePose: GlobePose | null = null;
  /** The map as last given to the names, for the globe's own. */
  private readonly globeNames = {
    names: new Map() as ReadonlyMap<string, NameEntry>,
    players: new Map() as ReadonlyMap<number, PlayerState>,
    statics: new Map<string, PlayerStatic>(),
    mine: 0,
  };
  private effects: EffectsPass;
  private samRadiusPass: SAMRadiusPass;
  private zonePass: ZonePass;
  private crosshairPass: CrosshairPass;
  private railroadPass: RailroadPass;
  private barPass: BarPass;
  private hullMarksPass: HullMarksPass;
  private famousShip: FamousShip | null = null;
  private worldTextPass: WorldTextPass;
  private selectionBoxPass: SelectionBoxPass;
  private moveIndicatorPass: MoveIndicatorPass;
  private nukeTrajectoryPass: NukeTrajectoryPass;
  private nukeTelegraphPass: NukeTelegraphPass;
  private heatManager: HeatManager;
  private affiliationPalette: AffiliationPalette;
  private coordinateGridPass: CoordinateGridPass;
  private spawnOverlayPass: SpawnOverlayPass;
  private smallPlayerGlowPass: SmallPlayerGlowPass;
  private inSpawnPhase = false;

  // Map-layer passes keyed by layer id, drawn between terrain and territory.
  private mapLayerPasses: Map<string, MapLayerPass> = new Map();
  /** The layers the map was painted from, which are not drawn themselves. */
  private paintedFrom = new Map<string, "land" | "sea">();
  /** R8UI terrain-bytes texture shared by all layer passes. */
  private terrainBytesTex: WebGLTexture | null = null;
  /** The Earth, with its poles, its climates and its seasons. */
  private polar = false;
  /** Its frost, once it is known to be the Earth. */
  private frost: Frost | null = null;
  /** Stored layer definitions for context-restore re-creation. */
  private storedLayers: MapLayer[] = [];
  /** Stored layer images for context-restore re-creation. */
  private storedLayerImages: Map<string, ImageBitmap> = new Map();

  private paletteTex: WebGLTexture;
  private paletteData: Float32Array;
  // Per-player trail-effect palette, keyed by smallID (RGBA32F,
  // 4096×(MAX_TRAIL_COLORS·TRAIL_EFFECT_BLOCKS)): one MAX_TRAIL_COLORS-row block
  // per trail effectType (block 0 = transportShipTrail, block 1 = nukeTrail).
  // Sampled by TrailPass; the shader picks the block from the trail tile's nuke
  // bit.
  private effectTex: WebGLTexture;
  private patternMetaTex: WebGLTexture;
  private patternDataTex: WebGLTexture;
  private skinAtlas: SkinAtlasArray;
  private skinLayerTex: WebGLTexture;
  /** CPU-side mirror of skinLayerTex (0 = no skin, otherwise layer + 1). */
  private skinLayerCpu: Uint8Array;
  /** Per-player anchor (x,y) for skin sampling. (0,0) = world-origin anchor. */
  private skinAnchorTex: WebGLTexture;
  private skinAnchorCpu: Uint16Array;
  private canvas: HTMLCanvasElement;
  private settings: RenderSettings;
  private sceneTarget: RenderTarget;
  private lights = true;
  private raf: typeof requestAnimationFrame;
  private caf: typeof cancelAnimationFrame;

  private animId: number | null = null;
  private frameTick = 0;
  private mapW = 0;
  private mapH = 0;

  // Last-uploaded unit/structure maps (selection box + bar pass inputs)
  private lastUnits: Map<number, UnitState> = new Map();
  private lastStructures: Map<number, UnitState> = new Map();

  // Local player relationship data (for SAM radius coloring)
  private localPlayerID = 0;
  private playerTeams = new Map<number, string>(); // smallID → team

  // Alt-view: affiliation recoloring (space hold)
  private altView = false;
  // Grid-view: coordinate grid overlay (M toggle)
  private gridView = false;

  // SAM radius visibility tracking (show if either source is true)
  private samGhostVisible = false;
  private samHighlightVisible = false;

  // Warship selection — supports any number of selections.
  private selectedUnitIds: number[] = [];
  /** Reusable scratch buffer of {x,y,r,g,b} for the selection-box pass. */
  private readonly selectionBoxEntries: import("./passes/SelectionBoxPass").SelectionEntry[] =
    [];
  private readonly textBoundsScratch = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private readonly effectBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private readonly namesBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  private effectLevel: EffectLevel = "full";
  private readonly offReducedMotion = onReducedMotionChange(() =>
    this.setEffects(this.effectLevel),
  );

  constructor(
    canvas: HTMLCanvasElement,
    header: RendererConfig,
    terrainSource: () => Uint8Array,
    paletteData: Float32Array,
    private readonly config: Config,
    settings: RenderSettings,
    raf: typeof requestAnimationFrame = requestAnimationFrame.bind(window),
    caf: typeof cancelAnimationFrame = cancelAnimationFrame.bind(window),
  ) {
    this.canvas = canvas;
    // Settings are resolved (defaults + user overrides) by the caller and
    // passed in, so every pass — including texture-baking ones like terrain —
    // is built with the final values. Live changes mutate this object in place.
    this.settings = settings;
    this.raf = raf;
    this.caf = caf;

    // Demand a GPU-accelerated context. A software (SwiftShader) or missing
    // WebGL2 context throws GLUnavailableError, which the game-start path
    // turns into an actionable gate instead of letting the game crawl at
    // ~1fps. A fingerprint-capped context ("limited" — MAX_TEXTURE_SIZE below
    // the palette width, #4357) proceeds anyway; glLimited lets the owner
    // warn the player that the map may render with black areas.
    const res = initGL(canvas, {
      alpha: false,
      antialias: false,
      powerPreference: "high-performance",
    });
    if (res.gl === null) {
      throw new GLUnavailableError(res.status, res.renderer, res.statusMessage);
    }
    this.glLimited =
      res.status === "limited"
        ? { renderer: res.renderer, maxTextureSize: res.maxTextureSize }
        : null;
    const gl = res.gl;
    this.gl = gl;
    this.gpu = {
      renderer: res.renderer,
      maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
      memory: trackGpuMemory(gl),
      clock: new GpuClock(gl),
    };
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

    const floatExt = gl.getExtension("EXT_color_buffer_float");
    if (!floatExt)
      console.warn("EXT_color_buffer_float not available — palette may fail");

    const mapW = header.mapWidth;
    const mapH = header.mapHeight;
    this.mapW = mapW;
    this.mapH = mapH;

    this.camera = new Camera(mapW, mapH);

    // --- Terrain (static) ---
    // Bake once and let the array go — nothing below retains map-sized
    // terrain bytes; re-bakes call terrainSource again.
    const terrainBytes = terrainSource();
    this.terrain = terrainBytes;
    this.terrainPass = new TerrainPass(
      gl,
      terrainSource,
      terrainBytes,
      mapW,
      mapH,
      {
        backgroundColor:
          hexToRgb(this.settings.terrain.backgroundColor) ?? undefined,
        oceanColor: hexToRgb(this.settings.terrain.oceanColor) ?? undefined,
        sandColor: hexToRgb(this.settings.terrain.sandColor) ?? undefined,
        plainsColor: hexToRgb(this.settings.terrain.plainsColor) ?? undefined,
        highlandColor:
          hexToRgb(this.settings.terrain.highlandColor) ?? undefined,
        mountainColor:
          hexToRgb(this.settings.terrain.mountainColor) ?? undefined,
      },
    );

    // --- Terrain bytes R8UI texture (shared by map-layer passes) ---
    this.terrainBytesTex = createTexture2D(gl, {
      width: mapW,
      height: mapH,
      internalFormat: gl.R8UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_BYTE,
      data: terrainBytes,
      filter: gl.NEAREST,
    });

    // --- Shared palette texture (RGBA32F, 4096×2) ---
    this.paletteData = paletteData;
    const palW = getPaletteSize();
    this.paletteTex = createTexture2D(gl, {
      width: palW,
      height: 2,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: paletteData,
      filter: gl.NEAREST,
    });

    // Per-player effect texture: EFFECT_PALETTE_BLOCKS stacked blocks of
    // MAX_TRAIL_COLORS rows (block 0 = transportShipTrail, block 1 = nukeTrail,
    // block 2 = structures, block 3 = warship, block 4 = train, block 5 =
    // railroad). Starts zeroed (color count 0 everywhere = no effect →
    // territory/player color).
    const effectRows = MAX_TRAIL_COLORS * EFFECT_PALETTE_BLOCKS;
    this.effectTex = createTexture2D(gl, {
      width: palW,
      height: effectRows,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: new Float32Array(palW * effectRows * 4),
      filter: gl.NEAREST,
    });

    this.patternMetaTex = createTexture2D(gl, {
      width: palW,
      height: 1,
      internalFormat: gl.RGBA32F,
      format: gl.RGBA,
      type: gl.FLOAT,
      data: new Float32Array(palW * 4),
      filter: gl.NEAREST,
    });

    this.patternDataTex = createTexture2D(gl, {
      width: 1024,
      height: palW,
      internalFormat: gl.R8UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_BYTE,
      data: new Uint8Array(palW * 1024),
      filter: gl.NEAREST,
    });

    // --- Skin atlas (TEXTURE_2D_ARRAY of PNG layers) + per-player layer map ---
    this.skinLayerCpu = new Uint8Array(palW);
    this.skinLayerTex = createTexture2D(gl, {
      width: palW,
      height: 1,
      internalFormat: gl.R8UI,
      format: gl.RED_INTEGER,
      type: gl.UNSIGNED_BYTE,
      data: this.skinLayerCpu,
      filter: gl.NEAREST,
    });
    // Per-player skin anchor: RG16UI, 2× uint16 per player → 4 bytes each.
    // (0,0) sentinel means "no anchor" — shader uses world origin.
    this.skinAnchorCpu = new Uint16Array(palW * 2);
    this.skinAnchorTex = createTexture2D(gl, {
      width: palW,
      height: 1,
      internalFormat: gl.RG16UI,
      format: gl.RG_INTEGER,
      type: gl.UNSIGNED_SHORT,
      data: this.skinAnchorCpu,
      filter: gl.NEAREST,
    });
    // Construct with no URLs — the real atlas is built once initSkinAtlas() is
    // called with the locked-in player skin URLs at game start.
    this.skinAtlas = new SkinAtlasArray(gl, [], () => {});

    // --- Border compute (creates its own borderTex) ---
    // Need a temporary tileTex reference for border compute — we'll create
    // GPUResources first, then wire everything.
    // But borderPass creates its own borderTex internally, so we need to
    // create GPUResources with it. Let's sequence carefully:

    // 1. Create GPUResources (creates tileTex, trailTex, heatTexA/B)
    //    borderTex placeholder — we'll get it from borderPass
    //    First create a dummy, then replace after borderPass is created.

    // Actually: borderPass creates its own internal borderTex (RGBA8).
    // We need tileTex to exist before borderPass. So:
    //   a) Create shared resources (tileTex, trailTex, heatA/B)
    //   b) Create borderPass with tileTex → gives us borderTex
    //   c) Store borderTex in res

    // Create shared textures except borderTex
    this.res = createGPUResources(gl, mapW, mapH, this.paletteTex, null!);

    // --- Border compute (needs tileTex) ---
    this.borderPass = new BorderComputePass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.terrainPass.texture(),
      (x, y) => this.isLand(x, y),
      (y, into) => this.territoryPass.ownersAlong(y, 1, into),
      this.settings,
    );
    this.res.borderTex = this.borderPass.getBorderTex();
    this.terrainPass.setTiles(this.res.tileTex);
    this.coastalWallPass = new CoastalWallPass(
      gl,
      this.terrainPass,
      this.res.tileTex,
      mapW,
      mapH,
    );
    this.gunWatersPass = new GunWatersPass(gl);
    const styleAt = styleMap(mapW, mapH);
    const land: Land = {
      ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
      isLand: (x, y) => this.isLand(x, y),
      taken: (x, y) => this.railroadPass.railAt(x, y),
      styleAt,
      heightAt: (x, y) => this.terrain[y * mapW + x] & MAGNITUDE_MASK,
    };
    this.seaPass = new SeaPass(
      gl,
      mapW,
      mapH,
      // What lives in the sea keeps off a known island.
      (x, y) => (this.sights.isle(x, y) ? 0x80 : this.terrain[y * mapW + x]),
      () => this.gameSeconds(),
      this.terrainBytesTex,
    );
    this.placesPass = new PlacesPass(
      gl,
      this.res.tileTex,
      this.paletteTex,
      this.terrainBytesTex,
      mapW,
      mapH,
      land,
    );
    const { claims } = this.placesPass;
    this.sights = new Sights(this.placesPass.soil(), mapW, mapH);
    this.beastsPass = new BeastsPass(gl, mapW, mapH, land, claims, {
      fronts: () => this.effects.director.stretches,
      torn: () => this.tracesPass.torn(),
      wooded: (x, y) => this.naturePass?.living?.wooded(x, y) ?? false,
      laid: (x, y) => this.seasonsPass.at(x, y),
    });
    this.bridgePass = new BridgePass(
      gl,
      this.paletteTex,
      this.placesPass.materials(),
      mapW,
      mapH,
      {
        ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
        styleAt,
        knowledge: () => this.effects.knowledge,
        brush: (x, y, concern) => this.effects.brush(x, y, concern),
      },
    );
    this.armyTintPass = new ArmyTintPass(
      gl,
      this.res.tileTex,
      mapW,
      mapH,
      this.terrainBytesTex,
      paletteData,
    );

    // --- Defense coverage (needs tileTex) — per-tile "defended by same-owner
    // post" flag, stamped one instanced circle per post. Replaces the old
    // 64-cap uniform loop; consumed by BorderStampPass. ---
    this.defenseCoveragePass = new DefenseCoveragePass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.settings,
    );

    // --- Heat manager (needs tileTex, heatTexA/B) ---
    this.heatManager = new HeatManager(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.res.heatTexA,
      this.res.heatTexB,
      this.settings,
    );

    // --- Territory (needs tileTex, paletteTex, patternTexs, skinTexs) ---
    this.territoryPass = new TerritoryPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.paletteTex,
      this.patternMetaTex,
      this.patternDataTex,
      this.skinAtlas.texture,
      this.skinLayerTex,
      this.skinAnchorTex,
      this.settings,
    );
    // Route per-tile changes to the border pass so it can scatter-recompute
    // just the affected tiles instead of rebuilding the whole map. A tile
    // changing owner can also flip its defense-coverage flag (same-owner test),
    // so mark the coverage stale too — one coalesced re-stamp happens per frame.
    this.territoryPass.setBorderPatchConsumer((x, y, prevOwner, newOwner) => {
      this.borderPass.patchTile(x, y, prevOwner, newOwner);
      this.borderSquares.tileTaken(x, y);
      this.defenseCoveragePass.markTileDirty(x, y);
      this.effects.tileTaken(x, y, prevOwner, newOwner);
      this.placesPass.tileTaken(x, y, prevOwner);
      this.bridgePass.tileTaken(x, y, prevOwner, newOwner);
      this.influences.tileTaken(x, y, newOwner);
    });
    this.territoryPass.setFalloutConsumer((x, y) =>
      this.heatManager.flipped(x, y),
    );
    this.influences = new InfluenceBoard(gl, {
      mapW,
      mapH,
      ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
      ownersAlong: (y, stride, into) =>
        this.territoryPass.ownersAlong(y, stride, into),
      me: () => this.localPlayerID,
    });
    this.convoys = new Convoys(
      {
        isLand: (x, y) => this.isLand(x, y),
        ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
        iceNow: () => {
          const { ice } = this.seasons();
          return (x, y) => this.frost?.isIce(x, y, ice) ?? false;
        },
      },
      mapW,
    );
    this.influencePass = new InfluencePass(
      gl,
      this.res.tileTex,
      mapW,
      mapH,
      this.influences,
    );
    this.bountyPass = new BountyPass(
      gl,
      this.res.tileTex,
      this.res.borderTex,
      this.influences,
    );
    this.influencePass.setCalm(prefersReducedMotion());
    this.bountyPass.setCalm(prefersReducedMotion());
    this.iceMarchPass = new IceMarchPass(
      gl,
      this.res.tileTex,
      this.res.paletteTex,
      () => this.terrainPass.brokenIce.texture(),
      mapW,
      mapH,
    );
    this.risingPass = new RisingPass(
      gl,
      this.res.tileTex,
      this.paletteTex,
      this.influences,
    );
    this.risingPass.setCalm(prefersReducedMotion());
    this.sealPass = new SealPass(
      gl,
      this.terrainBytesTex,
      mapW,
      { isLand: (x, y) => this.isLand(x, y) },
      this.influences,
    );
    this.sealPass.setCalm(prefersReducedMotion());

    // --- Spawn overlay (needs tileTex) ---
    this.spawnOverlayPass = new SpawnOverlayPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.settings.spawnOverlay,
    );

    this.smallPlayerGlowPass = new SmallPlayerGlowPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.settings.smallPlayerGlow,
    );

    // --- Trail (needs trailTex, paletteTex, effectTex) ---
    this.trailPass = new TrailPass(
      gl,
      mapW,
      mapH,
      this.res.trailTex,
      this.paletteTex,
      this.effectTex,
      this.settings,
    );

    // --- Spiral nukeTrail ribbons (drawn above trails, below missiles) ---
    this.spiralRibbonPass = new SpiralRibbonPass(gl, this.settings);

    // --- Border stamp (needs tileTex, paletteTex, borderTex) ---
    this.borderSquares = new BorderSquares(
      mapW,
      mapH,
      () => this.territoryPass.shownTiles(),
      Math.floor(this.settings.mapOverlay.highlightThicken),
    );
    this.borderStampPass = new BorderStampPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.paletteTex,
      this.res.borderTex,
      this.borderSquares,
      this.settings,
    );
    this.borderStampPass.setDefenseCoverageTex(
      this.defenseCoveragePass.getCoverageTex(),
    );

    // --- Fallout bloom (needs tileTex, heatManager) ---
    this.bloomPass = new FalloutBloomPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.heatManager,
      this.settings,
    );

    // --- Point lights ---
    this.pointLightPass = new PointLightPass(
      gl,
      header,
      paletteData,
      this.settings,
      {
        courseNow: (id) => this.unitPass.courseNow(id),
        showsOf: (id) => this.unitPass.showsOf(id),
        part: () => this.unitPass.part(),
      },
      () => this.influences.darkness(this.gameSeconds()),
    );

    // --- Fallout light (needs tileTex + heatManager; particle flicker is
    //     computed inline using the falloutBloom particle settings) ---
    this.falloutLightPass = new FalloutLightPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.heatManager,
      this.settings,
    );

    // --- Lightmap orchestrator ---
    this.lightmapPass = new LightmapPass(
      gl,
      mapW,
      mapH,
      this.pointLightPass,
      this.falloutLightPass,
      this.settings,
    );

    // --- Night composite ---
    this.nightCompositePass = new NightCompositePass(gl, this.settings);
    window.addEventListener("sov-day-night", this.onDayNight);

    // --- Railroad (needs tileTex, paletteTex, effectTex) ---
    this.railroadPass = new RailroadPass(
      gl,
      mapW,
      mapH,
      this.res.tileTex,
      this.paletteTex,
      this.effectTex,
      this.terrainBytesTex,
      this.settings,
    );

    // --- Range circle (ghost preview radius) ---
    this.rangeCirclePass = new RangeCirclePass(gl, this.settings);
    this.zonePass = new ZonePass(gl);
    this.worldEventPass = new WorldEventPass(gl);
    this.wonderPass = new WonderPass(gl, this.paletteTex);
    this.wonderPass.setShine(!prefersReducedMotion());
    this.skyPass = new SkyPass(gl, mapW, mapH);
    this.stormsPass = new StormsPass(gl, mapW, mapH, this.terrainBytesTex);
    this.seasonsPass = new SeasonsPass(
      gl,
      mapW,
      mapH,
      this.terrainBytesTex,
      terrainBytes,
      this.res.tileTex,
      {
        // Nothing but grass where no tree is known.
        burnable: (x, y) => this.naturePass?.burnable(x, y) ?? 0,
        burn: (x, y, radius, at) => {
          this.naturePass?.living?.harms.burn(x, y, radius, at);
          // A game taken up again tells its old fires anew: the houses have
          // kept theirs.
          const fresh = this.gameSeconds() - at < 10;
          if (fresh && (this.naturePass?.burnable(x, y) ?? 0) > 0.3) {
            this.placesPass.singed(x, y);
          }
        },
      },
    );
    this.tracesPass = new TracesPass(
      gl,
      mapW,
      mapH,
      this.res.borderTex,
      (x, y) => this.territoryPass.ownerAt(x, y),
      (x, y, side) => this.placesPass.builtIn(x, y, side, side),
    );
    this.countriesPass = new CountriesPass(
      gl,
      mapW,
      mapH,
      (x, y) => this.territoryPass.ownerAt(x, y),
      (x, y, w, h) => this.placesPass.builtIn(x, y, w, h).length > 0,
    );
    this.placesPass.setLamps(this.countriesPass.lamps);
    this.placesPass.setTracks(() => this.railroadPass.laid());
    this.pointLightPass.brightness = (x, y, owner) =>
      this.countriesPass.brightness(x, y, owner);
    this.regionHighlightPass = new RegionHighlightPass(gl);
    this.frontHoverPass = new RegionHighlightPass(gl);

    // --- SAM radius overlay (dashed green circles during build mode) ---
    this.samRadiusPass = new SAMRadiusPass(gl, mapW, this.settings);
    this.samRadiusPass.setPaletteData(paletteData);

    // --- Crosshair (warship placement) ---
    this.crosshairPass = new CrosshairPass(gl);

    // --- Remaining passes (unchanged from v1) ---
    this.structurePass = new StructurePass(
      gl,
      header,
      this.paletteTex,
      this.effectTex,
      this.settings,
      config,
    );
    this.structurePass.setPins(this.placesPass.pins);
    this.studyMap = new StudyMap(
      ...([gl, this.res.tileTex, this.paletteTex] as const),
      ...([() => this.terrainBytesTex, mapW, mapH] as const),
      () => this.terrainPass.paint.land,
    );
    this.studyMarks = new StudyMarks(
      ...([gl, this.paletteTex, () => this.structurePass.icons] as const),
      (x, y) => this.territoryPass.ownerAt(x, y),
    );
    this.structurePass.setUnder((country, tick) =>
      this.influences.under(country, tick / 10),
    );
    this.structurePass.setBurning(
      (x, y) => this.seasonsPass.at(x, y) === Laid.Fire,
    );
    this.structureLevelPass = new StructureLevelPass(
      gl,
      header,
      this.settings,
      this.structurePass,
    );
    this.unitPass = new UnitPass(
      gl,
      header,
      this.paletteTex,
      this.effectTex,
      this.settings,
      config,
      this.terrainBytesTex,
      (airport) => this.placesPass.runways(airport),
    );
    this.unitPass.setShores((x, y) => this.isLand(x, y));
    this.namePass = new NamePass(
      gl,
      header,
      paletteData,
      this.settings,
      config,
    );
    this.fxPass = new FxPass(gl, header, this.settings);
    this.effects = new EffectsPass(gl, mapW, this.paletteData, {
      flash: (x, y, r, s, d) => this.pointLightPass.flash(x, y, r, s, d),
      scorch: (x, y, r, q, s) => this.territoryPass.scorch(x, y, r, q, s),
      wreck: (w) => this.unitPass.addWreck(w),
      struck: (b) => this.beastsPass.struck(b),
      roadOf: (id) => this.unitPass.roadOf(id),
      smokeOf: (id) => this.unitPass.smokeOf(id),
      tickSeconds: () => this.unitPass.tickSeconds,
      touching: () => this.unitPass.touching,
      dayAt: (x, y) => this.dayAt(x, y),
      isUnpaid: (smallID) => this.unpaid.has(smallID),
      isLand: (x, y) => this.isLand(x, y),
      ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
      word: (x, y, word) =>
        this.worldTextPass.addWord(
          x,
          y,
          translateText(`map_words.${word}`),
          word === "prize" ? PRIZE_COLOR : ROBBED_COLOR,
        ),
    });
    this.barPass = new BarPass(gl, this.settings, config, (id) =>
      this.unitPass.courseNow(id),
    );
    this.worldTextPass = new WorldTextPass(gl, this.settings, config);
    this.worldTextPass.setMapWidth(this.mapW);
    this.hullMarksPass = new HullMarksPass(gl, (id) =>
      this.unitPass.courseNow(id),
    );
    this.selectionBoxPass = new SelectionBoxPass(gl);
    this.moveIndicatorPass = new MoveIndicatorPass(gl, this.settings);
    this.nukeTrajectoryPass = new NukeTrajectoryPass(gl, this.settings);
    this.nukeTelegraphPass = new NukeTelegraphPass(gl, this.settings);

    // --- Scene capture target (for night composite) ---
    const sceneTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const sceneFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFbo);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      sceneTex,
      0,
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.sceneTarget = { fbo: sceneFbo, tex: sceneTex, w: 1, h: 1 };

    // --- Alt-view passes ---
    this.affiliationPalette = new AffiliationPalette(gl, this.settings);
    const affTex = this.affiliationPalette.getTexture();
    this.borderStampPass.setAffiliationTex(affTex);
    this.territoryPass.setAffiliationTex(affTex);
    this.unitPass.setAffiliationTex(affTex);
    this.structurePass.setAffiliationTex(affTex);
    this.trailPass.setAffiliationTex(affTex);
    this.coordinateGridPass = new CoordinateGridPass(
      gl,
      mapW,
      mapH,
      this.settings,
    );
    try {
      this.gridView = window.localStorage.getItem(GRID_VIEW_KEY) === "true";
    } catch {
      this.setGridView(false);
    }

    this.meet(header.players);
    // Team mode = any player has a team. Drives skin tint behavior:
    // FFA shows raw skin colors; teams multiply skin by team primary color.
    this.territoryPass.setTeamMode(this.playerTeams.size > 0);

    this.startLoop();
  }

  private renderLoop = (): void => {
    this.draw();
    this.animId = this.raf(this.renderLoop);
  };

  private startLoop(): void {
    this.animId ??= this.raf(this.renderLoop);
  }

  private stopLoop(): void {
    if (this.animId !== null) {
      this.caf(this.animId);
      this.animId = null;
    }
  }

  // ---------------------------------------------------------------------------
  // Canvas / Camera
  // ---------------------------------------------------------------------------

  resize(cssWidth: number, cssHeight: number): void {
    const dpr = renderDpr();
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.camera.resize(cssWidth, cssHeight);
  }

  setCameraState(x: number, y: number, z: number): void {
    this.camera.setCameraState(x, y, z);
  }

  // ---------------------------------------------------------------------------
  // Data upload
  // ---------------------------------------------------------------------------

  uploadTileAndTrailState(
    tileState: Uint16Array,
    trailState: Uint16Array,
  ): void {
    this.territoryPass.setLiveRef(tileState);
    this.trailPass.setLiveRef(trailState);
    // The influences may have come before the land they are on.
    const under = this.influences.all.map((s) => s.visual);
    if (under.length === 0) return;
    this.influences.measureAgain();
    this.convoys.forget();
    this.setInfluences(under);
  }

  uploadLiveDelta(
    tileState: Uint16Array,
    changedTiles: readonly number[],
  ): void {
    this.territoryPass.applyLiveDelta(tileState, changedTiles);
  }

  /** Drain all territory drip buckets to the GPU immediately. */
  flushTileDrip(): void {
    this.territoryPass.flushAllDripBuckets();
  }

  /** Forward live trail delta (dirty rows or changed tiles) to TrailPass. */
  uploadLiveTrailDelta(
    trailState: Uint16Array,
    dirtyRowMin: number,
    dirtyRowMax: number,
    changedTiles?: readonly number[],
  ): void {
    this.trailPass.applyLiveDelta(
      trailState,
      dirtyRowMin,
      dirtyRowMax,
      changedTiles,
    );
  }

  /** Adopt this tick's spiral nukeTrail ribbons (live refs from SpiralTrails). */
  updateSpiralRibbons(ribbons: readonly SpiralRibbon[]): void {
    this.spiralRibbonPass.updateRibbons(ribbons);
  }

  /** Re-upload palette data to the GPU texture (e.g. when players appear after initial startup). */
  updatePalette(paletteData: Float32Array): void {
    const gl = this.gl;
    // Mutate the stored array in-place so all passes sharing the reference see the update.
    this.paletteData.set(paletteData);
    // Re-upload to the GPU texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      getPaletteSize(),
      2,
      gl.RGBA,
      gl.FLOAT,
      this.paletteData,
    );
    // SAM radius pass stores its own copy
    this.samRadiusPass.setPaletteData(this.paletteData);
    this.armyTintPass.setPalette(this.paletteData);
    // Name pass caches per-player colors and bakes them into slot rows
    this.namePass.refreshPlayerColors(this.paletteData);
  }

  /** Re-upload the per-player effect texture (style + colors by smallID). */
  updateEffectPalette(effectData: Float32Array): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.effectTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      getPaletteSize(),
      MAX_TRAIL_COLORS * EFFECT_PALETTE_BLOCKS,
      gl.RGBA,
      gl.FLOAT,
      effectData,
    );
  }

  private meet(players: readonly PlayerStatic[]): void {
    for (const p of players) {
      if (p.team !== null) this.playerTeams.set(p.smallID, p.team);
      if (p.playerType === PlayerTypeEnum.Bot) this.unpaid.add(p.smallID);
      this.globeNames.statics.set(p.id, p);
    }
  }

  /** Register late-arriving players (updates palette + NamePass lookup maps). */
  addPlayers(
    players: PlayerStatic[],
    paletteData: Float32Array,
    patternMeta: Float32Array,
    patternData: Uint8Array,
  ): void {
    this.updatePalette(paletteData);
    this.uploadPatterns(patternMeta, patternData);

    this.namePass.addPlayers(players, this.paletteData);
    this.meet(players);
    // Renderer was constructed with players: [] (real list arrives via this
    // method), so team mode must be re-evaluated whenever new players arrive
    // — otherwise team games never enable the skin-tint branch.
    this.territoryPass.setTeamMode(this.playerTeams.size > 0);
  }

  /**
   * Re-upload already-registered players' palette, patterns, flags and crowns
   * after the cosmetics visibility settings change.
   */
  updatePlayerCosmetics(
    players: PlayerStatic[],
    paletteData: Float32Array,
    patternMeta: Float32Array,
    patternData: Uint8Array,
  ): void {
    this.updatePalette(paletteData);
    this.uploadPatterns(patternMeta, patternData);
    this.namePass.updatePlayerCosmetics(players);
  }

  private uploadPatterns(
    patternMeta: Float32Array,
    patternData: Uint8Array,
  ): void {
    const gl = this.gl;
    const palW = getPaletteSize();

    gl.bindTexture(gl.TEXTURE_2D, this.patternMetaTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      palW,
      1,
      gl.RGBA,
      gl.FLOAT,
      patternMeta,
    );

    gl.bindTexture(gl.TEXTURE_2D, this.patternDataTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      1024,
      palW,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      patternData,
    );
  }

  /**
   * Anchor a player's skin sampling at world coords (x, y). The center of the
   * skin image lines up with this tile. Default (0,0) anchors at world origin.
   */
  setPlayerSpawn(smallID: number, x: number, y: number): void {
    const off = smallID * 2;
    this.skinAnchorCpu[off] = x;
    this.skinAnchorCpu[off + 1] = y;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.skinAnchorTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      getPaletteSize(),
      1,
      gl.RG_INTEGER,
      gl.UNSIGNED_SHORT,
      this.skinAnchorCpu,
    );
  }

  /**
   * Allocate the skin atlas to exactly `urls.length` layers. The player set is
   * locked at game start so this is called once with the complete URL list;
   * URLs not in this set will be ignored by `setPlayerSkin`.
   *
   * Layers are zero-initialized (browsers do this for security regardless of
   * the GL spec's "undefined" wording), so players whose images haven't
   * decoded yet render with alpha=0 → falls through to base player color.
   */
  initSkinAtlas(urls: readonly string[]): void {
    this.skinAtlas.dispose();
    this.skinAtlas = new SkinAtlasArray(this.gl, urls, () => {});
    this.territoryPass.setSkinAtlas(this.skinAtlas.texture);
  }

  /**
   * Map a player to a pre-registered skin layer, or clear it with null. URLs
   * not registered via `initSkinAtlas` are silently dropped. If the image is
   * still decoding the layer renders transparent (zero-init) until decode
   * completes.
   */
  setPlayerSkin(smallID: number, url: string | null): void {
    let layer = -1;
    if (url !== null) {
      layer = this.skinAtlas.getLayer(url);
      if (layer < 0) return;
    }
    this.skinLayerCpu[smallID] = layer + 1;
    this.uploadSkinLayerTex();
  }

  private uploadSkinLayerTex(): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.skinLayerTex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      getPaletteSize(),
      1,
      gl.RED_INTEGER,
      gl.UNSIGNED_BYTE,
      this.skinLayerCpu,
    );
  }

  uploadRailroadState(
    data: Uint8Array,
    rails: ReadonlyMap<number, LaidRail>,
    dirtyRowMin?: number,
    dirtyRowMax?: number,
  ): void {
    this.railroadPass.uploadRailroadState(data, rails);
    this.placesPass.railsLaid(dirtyRowMin, dirtyRowMax);
  }

  planTraffic(
    units: Map<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void {
    this.unitPass.planTraffic(units, gameTick, ways);
  }

  leaveThreads(): void {
    this.unitPass.leaveThreads();
  }

  updateUnits(
    units: Map<number, UnitState>,
    gameTick: number,
    ways?: KnownWays,
  ): void {
    this.sunTick = gameTick;
    this.lastUnits = units;
    this.frameTick++;
    const { guests, landed } = this.convoys.at(gameTick);
    this.unitPass.setGuests(guests);
    this.unitPass.updateUnits(units, gameTick, ways);
    this.placesPass.tickCrossings(units, ways ?? NO_WAYS, gameTick, (engine) =>
      this.unitPass.tailOf(engine),
    );
    // Convoys that reached their port.
    if (landed.length > 0) this.effects.applyDeadUnits(landed);
    this.barPass.updateBars(units);
    // Lights go by where the units are now, from the same picture on.
    this.pointLightPass.updateLights(units, gameTick);
  }

  /** Fronts, wakes, launches: once updateUnits() has placed the units. */
  playEffects(units: Map<number, UnitState>, gameTick: number): void {
    if (gameTick === this.effectsTick) return;
    this.effectsTick = gameTick;
    this.effects.tick(units, gameTick);
  }

  /** What goes by the units and by the effects' fronts, after playEffects(). */
  followUnits(units: Map<number, UnitState>, gameTick: number): void {
    if (gameTick !== this.followedTick) {
      this.followedTick = gameTick;
      this.bridgePass.update(units, gameTick);
      this.tracesPass.tick(gameTick, this.effects.director.stretches);
      this.countriesPass.tick(
        gameTick,
        this.globeNames.players.values(),
        this.tracesPass.torn(),
        units,
      );
      this.placesPass.tick(gameTick, this.tracesPass.torn());
      this.naturePass?.tick(gameTick / 10);
      this.sealPass.tick(units, gameTick);
      this.globePass?.tick(units);
    }
    this.samRadiusPass.setTick(gameTick);
    const { switched, served } = this.structurePass.turnRings(units, gameTick);
    if (served) {
      this.samRadiusPass.updateStructures(units);
      this.stampPosts(units, gameTick);
    }
    if (switched || this.placesPass.isLevyNews(gameTick)) {
      this.placesPass.update(units, gameTick);
    }
    this.heatManager.decayHeat();
  }

  updateNames(
    names: Map<string, NameEntry>,
    players: Map<number, PlayerState>,
    snap: boolean,
    statusData?: Map<number, PlayerStatusData>,
  ): void {
    this.namePass.updateNames(names, players, snap, statusData);
    this.effects.setPlayers(players);
    this.globeNames.names = names;
    this.globeNames.players = players;

    // Extract local player's allies + teammates for SAM radius coloring
    if (this.localPlayerID > 0) {
      const localPS = players.get(this.localPlayerID);
      const friendly = new Set(localPS?.allies ?? []);
      const myTeam = this.playerTeams.get(this.localPlayerID);
      if (myTeam !== undefined) {
        for (const [sid, team] of this.playerTeams) {
          if (team === myTeam && sid !== this.localPlayerID) friendly.add(sid);
        }
      }
      this.samRadiusPass.setAllies(friendly);
      this.unitPass.setAllies(friendly);
    }
  }

  /** Re-resolve player name strings live (e.g. anonymous-names toggle). */
  refreshNames(displayNames: Map<string, string>): void {
    this.namePass.refreshNames(displayNames);
  }

  updateRelations(data: Uint8Array, size: number): void {
    this.borderPass.updateRelations(data, size);
    this.studyMap.setRelations(data, size);
  }

  /** The countries the player is at war with. */
  setWars(wars: ReadonlySet<number>): void {
    this.studyMap.setWars(wars);
  }

  updateStructures(units: Map<number, UnitState>): void {
    this.lastStructures = units;
    this.structurePass.updateStructures(units, this.sunTick);
    this.structureLevelPass.updateStructures(units);
    this.samRadiusPass.updateStructures(units);
    this.seaPass.updateStructures(units);
    this.unitPass.setStructures(units);
    this.stampPosts(units, this.sunTick);
  }

  /** The borders the defence posts hold: those that work. */
  private stampPosts(units: Map<number, UnitState>, tick: number): void {
    const posts: { x: number; y: number; ownerID: number }[] = [];
    const w = this.mapW;
    for (const u of unitsOfType(units, UT_DEFENSE_POST)) {
      if (worksAt(u, tick)) {
        posts.push({
          x: u.pos % w,
          y: (u.pos - (u.pos % w)) / w,
          ownerID: u.ownerID,
        });
      }
    }
    this.defenseCoveragePass.updateDefensePosts(posts);
  }

  spreadPins(): void {
    this.structurePass.spread();
  }

  /** What grows around the buildings, on the ground. */
  updatePlaces(units: Map<number, UnitState>): void {
    this.placesPass.update(units, this.sunTick);
  }

  applyDeadUnits(deadUnits: DeadUnitFx[]): void {
    if (deadUnits.length > 0) {
      this.fxPass.applyDeadUnits(deadUnits);
      this.effects.applyDeadUnits(deadUnits);
      this.seaPass.applyDeadUnits(deadUnits);
      for (const d of deadUnits) this.shakes(d);
    }
  }

  /** What stands at that point of the map (tiles, and parts of them), of all
   *  that is drawn there now: a house, a mill, a building, or nothing. */
  standingAt(x: number, y: number): Standing | null {
    return this.placesPass.standingAt(x, y, this.screenZoom());
  }

  /** What grows at that point (tiles, and parts of them). */
  natureAt(x: number, y: number): NatureSeen | null {
    const flora = this.naturePass?.living;
    return flora ? natureAt(flora, x, y, this.sights) : null;
  }

  /** What lives or lies at that point of the water. */
  seaAt(x: number, y: number): SeaSeen | null {
    return this.seaPass.at(x, y, this.screenZoom());
  }

  /** An earthquake, or a great wave: the houses feel it that far. */
  shakeHouses(x: number, y: number, far: number): void {
    this.placesPass.struck(x, y, far);
  }

  /** The middle of a unit that moves, as it is drawn now (tiles). */
  drawnAt(unitID: number): { x: number; y: number } | null {
    const course = this.unitPass.courseNow(unitID);
    if (course === undefined) return null;
    const { x, y } = placeOf(course, this.unitPass.glide());
    return { x, y };
  }

  /** The houses around feel a bomb, and a missile a little. */
  private shakes({ unitType, reachedTarget, pos }: DeadUnitFx): void {
    if (!reachedTarget) return;
    const far =
      NUKE_MAGNITUDES[unitType]?.outer ??
      (unitType === UT_CRUISE_MISSILE ? MISSILE_REACH : 0);
    if (far === 0) return;
    const [x, y] = [pos % this.mapW, Math.floor(pos / this.mapW)];
    this.placesPass.struck(x, y, far);
    // What the great bombs burn is told tile by tile (blast).
    if (unitType === UT_CRUISE_MISSILE) this.naturePass?.struck(x, y, far);
    else this.beastsPass.burnt(x, y, far);
  }

  applyRailroadDust(tileRefs: number[]): void {
    this.effects.director.railsLaid(tileRefs);
  }

  applyGreatMoments(
    eliminations: readonly EliminationFx[],
    victories: readonly VictoryFx[],
  ): void {
    this.effects.applyGreatMoments(eliminations, victories);
  }

  /** One effect on demand (the solo test panel's gallery). */
  playScene(name: SceneName, x: number, y: number, owner: number): void {
    this.effects.director.perform(name, x, y, owner);
  }

  /** The weather of the gallery, passing over that place (tiles). */
  callSky(kind: CalledSky, x: number, y: number): void {
    this.skyPass.call(kind, x, y);
  }

  /** How many sparks, how much countryside (the map's quality). */
  setEffects(level: EffectLevel): void {
    this.effectLevel = level;
    this.influencePass.setCalm(prefersReducedMotion());
    this.sealPass.setCalm(prefersReducedMotion());
    this.bountyPass.setCalm(prefersReducedMotion());
    this.risingPass.setCalm(prefersReducedMotion());
    const moving = prefersReducedMotion() ? "least" : level;
    this.effects.setLevel(moving);
    this.skyPass.setLevel(moving);
    this.tracesPass.setLevel(level);
    this.seasonsPass.setLevel(level);
    this.seasonsPass.setLively(moving !== "least");
    this.stormsPass.setLively(moving !== "least");
    this.countriesPass.setLevel(level);
    this.placesPass.setLevel(level);
    this.seaPass.setLevel(level, prefersReducedMotion());
    this.naturePass?.setLevel(level);
    this.beastsPass.setLevel(level, prefersReducedMotion());
    this.terrainPass.setLively(level !== "least");
  }

  /**
   * Update terrain texels for regions whose terrain bytes changed (e.g. water
   * nukes converting land → water). Each rect's bytes are stored row-major,
   * concatenated in `bytes` in rect order. Forwards to both TerrainPass (RGBA
   * color) and RailroadPass (R8UI water-detection for bridges). One
   * texSubImage2D per rect — per-tile uploads cost hundreds of ms for a
   * massive bomb.
   */
  applyTerrainRects(rects: readonly TerrainRect[], bytes: Uint8Array): void {
    if (rects.length === 0) return;
    this.terrainPass.applyTerrainRects(rects, bytes);
    this.railroadPass.applyTerrainRects(rects, bytes);
    let at = 0;
    for (const r of rects) {
      for (let y = r.y; y < r.y + r.h; y++, at += r.w) {
        this.terrain.set(bytes.subarray(at, at + r.w), y * this.mapW + r.x);
      }
    }
  }

  private isLand(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.mapW || y >= this.mapH) return false;
    return (this.terrain[y * this.mapW + x] & LAND_BIT) !== 0;
  }

  /**
   * Rebuild the terrain texture from the current `settings.terrain` colors.
   * Terrain is baked into a GPU texture rather than read per-frame, so a
   * settings change needs this explicit rebuild.
   */
  rebuildTerrain(): void {
    this.terrainPass.setTerrainColors({
      backgroundColor:
        hexToRgb(this.settings.terrain.backgroundColor) ?? undefined,
      oceanColor: hexToRgb(this.settings.terrain.oceanColor) ?? undefined,
      sandColor: hexToRgb(this.settings.terrain.sandColor) ?? undefined,
      plainsColor: hexToRgb(this.settings.terrain.plainsColor) ?? undefined,
      highlandColor: hexToRgb(this.settings.terrain.highlandColor) ?? undefined,
      mountainColor: hexToRgb(this.settings.terrain.mountainColor) ?? undefined,
    });
  }

  applyConquestEvents(events: ConquestFx[]): void {
    if (events.length > 0) {
      this.worldTextPass.applyConquestEvents(events);
    }
  }

  setAttackTroopLabels(
    labels: import("./passes/WorldTextPass").AttackTroopLabel[],
  ): void {
    this.worldTextPass.setAttackTroopLabels(labels);
  }

  applyBonusEvents(events: BonusEvent[]): void {
    if (events.length === 0) return;
    // In live game, filter to local player only. In replay (localPlayerID=0), show all.
    const filtered =
      this.localPlayerID > 0
        ? events.filter((e) => e.smallID === this.localPlayerID)
        : events;
    if (filtered.length === 0) return;
    this.worldTextPass.applyBonusEvents(filtered);
    this.effects.applyGold(filtered);
  }

  triggerBlockedFlash(tileX: number, tileY: number): void {
    this.crosshairPass.triggerBlockedFlash(tileX, tileY);
  }

  updateAttackRings(rings: AttackRingInput[]): void {
    this.fxPass.updateAttackRings(rings);
  }

  setRegionHighlights(mask: RegionMask | null): void {
    this.regionHighlightPass.setMask(mask);
  }

  /** The stretch of border a click would attack (FrontHoverController). */
  setFrontHover(mask: RegionMask | null): void {
    this.frontHoverPass.setMask(mask);
  }

  /** The military bridge a click would build. */
  setBridgePlan(plan: BridgePlan | null): void {
    this.bridgePass.setPlan(plan);
  }

  /** Round zones drawn under the units: "reach" or "aim". */
  setZones(layer: string, zones: readonly Zone[]): void {
    this.zonePass.setZones(layer, zones);
  }

  setCoastalBatteries(batteries: readonly CoastalBatteryVisual[]): void {
    this.coastalWallPass.setBatteries(batteries);
  }

  /** The squares of water under the guns of a coast that changed. */
  updateGunWaters(layer: GunLayer, squares: readonly GunSquare[]): void {
    this.gunWatersPass.update(layer, squares);
  }

  /** Where the player's ships are and go: x, y, x, y... */
  setGunShips(ships: readonly number[]): void {
    this.gunWatersPass.setShips(ships);
  }

  setGunAim(at: { x: number; y: number } | null): void {
    this.gunWatersPass.setAim(at);
  }

  /** SovNation: frozen poles drawn on the Earth map. */
  setPolarClimate(polar: boolean): void {
    this.polar = polar;
    if (!polar) return;
    this.frost ??= new Frost(this.gl, this.mapW, this.mapH, (x, y) =>
      this.isLand(x, y),
    );
  }

  /** Some of the sea's ice was broken: by a bomb or a ship at `tile`. */
  breakIce(cells: Iterable<number>, tile: number, by: string): void {
    const ship = by === UT_AIRCRAFT_CARRIER || by === UT_WARSHIP;
    const x = (tile % this.mapW) + 0.5;
    const y = Math.floor(tile / this.mapW) + 0.5;
    const hole = ship ? null : { x, y, ...iceOpens(by) };
    const { brokenIce } = this.terrainPass;
    const reach = brokenIce.add(cells, hole, performance.now());
    this.effects.iceBroken(by, tile, reach);
  }

  /** All the ice that is broken now. */
  setBrokenIce(cells: ReadonlySet<number>): void {
    this.terrainPass.brokenIce.set(cells);
  }

  /** All the water that cold waves freeze now, whatever the winter. */
  setColdIce(cells: ReadonlySet<number>): void {
    this.frost?.setCold(cells, this.gameSeconds());
  }

  /** An army goes over the ice on foot, or no longer does. */
  iceCrossing(news: CrossingNews): void {
    const lost = this.iceMarchPass.tell(news, this.gameSeconds());
    if (lost !== null) this.effects.fallThroughIce(lost);
  }

  /** What time of the year it is, for all that changes with it. */
  seasons(): Seasons {
    return {
      ...seasonsAt(
        this.config.seasons() ? this.gameSeconds() * 10 : null,
        this.config.seasonShift(),
      ),
      earth: this.polar,
      rows: this.mapH,
      frost: this.frost?.texture ?? null,
    };
  }

  setWorldEvents(events: readonly WorldEventVisual[]): void {
    this.worldEventPass.setEvents(events.filter((e) => !isSeasons(e.kind)));
  }

  /** What the season's events do to the map, all of it each time. */
  setSeasonPicture(picture: SeasonPicture): void {
    const { storms, areas, fires, kept, dry } = picture;
    this.skyPass.spells = dry;
    this.stormsPass.set(storms);
    this.seasonsPass.keep(kept);
    this.seasonsPass.set(areas, fires, this.gameSeconds());
  }

  /** The influences under way, and those that have just ended. */
  setInfluences(influences: readonly InfluenceVisual[]): void {
    this.influences.set(influences);
    this.convoys.set(influences);
    this.risingPass.update();
    this.effects.setInfluences(this.influences.all, {
      isLand: (x, y) => this.isLand(x, y),
      ownerAt: (x, y) => this.territoryPass.ownerAt(x, y),
    });
    this.placesPass.setInfluences(this.influences.all);
    this.namePass.setBounties(
      new Set(
        influences
          .filter((v) => v.kind === "bounty" && v.endedTick === null)
          .map((v) => v.target),
      ),
    );
  }

  /** The stones of the named battles. */
  /** What war has done to the houses: it outlives a lost context. */
  setRavages(ravages: Ravages): void {
    this.placesPass.setRavages(ravages);
  }

  setMemorials(stones: readonly MemorialVisual[]): void {
    this.placesPass.setMemorials(stones);
  }

  /** The ship pointed at or selected: its marks, and its name if it has one. */
  setFamousShip(ship: FamousShip | null): void {
    this.famousShip = ship;
    this.hullMarksPass.show(ship);
  }

  /** The name goes with the ship, under it. */
  private placeShipName(css: number): void {
    const ship = this.famousShip;
    const course = ship?.name ? this.unitPass.courseNow(ship.unit) : undefined;
    if (ship === null || course === undefined) {
      this.worldTextPass.setShipName(null);
      return;
    }
    const { x, y, way } = placeOf(course, this.unitPass.glide());
    const { length, width } = drawnSize(ship.unitType, css);
    const down =
      (Math.abs(Math.sin(way)) * length + Math.abs(Math.cos(way)) * width) / 2;
    this.worldTextPass.setShipName({
      x: x - 0.5,
      y: y - 0.5,
      lift: down * css + 13,
      great: ship.name!,
      px: 14,
      color: ship.mine ? [0.98, 0.84, 0.52] : [1, 1, 1],
    });
  }

  showTitle(title: MapTitle): void {
    this.worldTextPass.showTitle(title);
  }

  /** The wonders of the world, with who has each. */
  setWonders(wonders: readonly WonderVisual[]): void {
    this.placesPass.setWonders(wonders);
    this.wonderPass.setWonders(wonders);
  }

  updateGhostPreview(data: GhostPreviewData | null): void {
    this.structurePass.updateGhostPreview(data);
    // One that is only upgraded stands there already.
    this.placesPass.setGhost(
      data === null || data.canUpgrade
        ? null
        : {
            type: data.ghostType,
            x: data.tileX,
            y: data.tileY,
            owner: data.ownerID,
            allowed: data.canBuild,
          },
    );
    this.placing = data !== null;
    this.syncMapDetail();
    this.railroadPass.updateGhostPreview(data);
    this.rangeCirclePass.updateGhostPreview(data);
    this.crosshairPass.updateGhostPreview(data);
    // The multiplier badge (x5) rides on the cost label but must show even
    // when there is no cost line — e.g. infinite gold (cost 0) or the
    // cursor-cost-label setting turned off.
    const times =
      data?.multiplier && data.multiplier > 1
        ? translateText("build_menu.upgrade_amount", {
            amount: data.multiplier.toString(),
          })
        : undefined;
    // Beside a building of its kind, a new one makes that one larger.
    const enlarges = data?.canUpgrade
      ? data.becomes === undefined
        ? translateText("build_menu.enlarge")
        : translateText("build_menu.enlarge_to", { name: data.becomes })
      : undefined;
    const topText =
      enlarges === undefined || times === undefined
        ? (enlarges ?? times)
        : `${enlarges} ${times}`;
    const showCost = data !== null && data.showCost && data.cost > 0;
    this.worldTextPass.setGhostCostLabel(
      data && (showCost || topText !== undefined)
        ? {
            tileX: data.tileX,
            tileY: data.tileY,
            cost: showCost ? data.cost : 0,
            canAfford: data.canAfford,
            canPlace: data.canBuild || data.canUpgrade,
            topText,
          }
        : null,
    );
    this.samGhostVisible =
      data !== null && SAM_RADIUS_GHOST_TYPES.has(data.ghostType);
    this.samRadiusPass.setVisible(
      this.samGhostVisible || this.samHighlightVisible,
    );
  }

  updateNukeTrajectory(data: NukeTrajectoryData | null): void {
    this.nukeTrajectoryPass.update(data);
  }

  updateNukeTelegraphs(data: NukeTelegraphData[]): void {
    this.nukeTelegraphPass.update(data);
  }

  updateSpawnOverlay(inSpawnPhase: boolean, centers: SpawnCenter[]): void {
    this.inSpawnPhase = inSpawnPhase;
    this.spawnOverlayPass.update(centers);
  }

  updateSmallPlayerGlow(set: Uint8Array | null): void {
    this.smallPlayerGlowPass.update(set);
  }

  // ---------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------

  /** A building follows the cursor. */
  private placing = false;
  /** A line of the build bar lights its buildings up on the map. */
  private pickingTypes = false;

  /**
   * SovNation: levels and rails are details that matter when building; the
   * rest of the time only those of the country under the cursor show.
   */
  private syncMapDetail(): void {
    this.structurePass.setPlacing(this.placing);
    this.structureLevelPass.setPlacing(this.placing);
    this.railroadPass.setRevealAll(this.placing || this.pickingTypes);
  }

  setHighlightOwner(ownerID: number): void {
    this.studyMap.look(ownerID);
    this.borderPass.setHighlightOwner(ownerID);
    this.borderStampPass.setHighlightOwner(ownerID);
    this.territoryPass.setHighlightOwner(ownerID);
    this.namePass.setHighlightOwner(ownerID);
    this.structurePass.setHighlightOwner(ownerID);
    this.structureLevelPass.setHighlightOwner(ownerID);
    this.railroadPass.setHighlightOwner(ownerID);
  }
  setMouseWorldPos(x: number, y: number): void {
    this.namePass.setMouseWorldPos(x, y);
  }
  setHighlightStructureTypes(unitTypes: string[] | null): void {
    this.structurePass.setHighlightTypes(unitTypes);
    this.structureLevelPass.setHighlightTypes(unitTypes);
    this.pickingTypes = (unitTypes?.length ?? 0) > 0;
    this.syncMapDetail();
    this.samHighlightVisible =
      unitTypes !== null &&
      unitTypes.some((t) => SAM_RADIUS_HIGHLIGHT_TYPES.has(t));
    this.samRadiusPass.setVisible(
      this.samGhostVisible || this.samHighlightVisible,
    );
  }

  setLocalPlayerID(id: number): void {
    if (id === this.localPlayerID) return;
    this.localPlayerID = id;
    this.globeNames.mine = id;
    this.samRadiusPass.setLocalPlayer(id);
    this.structurePass.setLocalPlayer(id);
    this.structureLevelPass.setLocalPlayer(id);
    this.studyMap.setLocalPlayer(id);
    this.namePass.setLocalPlayer(id);
    this.unitPass.setLocalPlayer(id);
    this.effects.setLocalPlayer(id);
    this.influencePass.setLocalPlayer(id);
    this.bountyPass.setLocalPlayer(id);
    this.sealPass.setLocalPlayer(id);
    this.risingPass.setLocalPlayer(id);
    this.railroadPass.setLocalPlayer(id);
    // Which of the countries under something are next to theirs.
    this.influences.measureAgain();
  }

  setLocalRailColor(r: number, g: number, b: number): void {
    this.railroadPass.setLocalRailColor(r, g, b);
  }

  setSAMAllianceClusters(clusters: Map<number, number>): void {
    this.samRadiusPass.setAllianceClusters(clusters);
  }

  /** The map to study the countries on, in the place of the game's own. */
  setAltView(active: boolean): void {
    this.altView = active;
    this.studyMap.forget();
  }

  setGridView(active: boolean): void {
    this.gridView = active;
    try {
      window.localStorage.setItem(GRID_VIEW_KEY, active ? "true" : "false");
    } catch {
      // Ignore if we are unable to use localstorage.
    }
  }

  getSettings(): RenderSettings {
    return this.settings;
  }

  // ---------------------------------------------------------------------------
  // Selection box (warship selection)
  // ---------------------------------------------------------------------------

  /** SovNation living army: the troop field to draw (ArmyTintPass). */
  setArmyTint(state: ArmyTintState): void {
    this.armyTintPass.setState(state);
    this.effects.setArmies(state);
    this.armies = state;
    this.naturePass?.setArmy(state);
  }

  private selectedShips: readonly number[] = [];
  private pointedShip: number | null = null;
  /** The ship under the pointer: its health and its rank show. */
  setPointedShip(id: number | null): void {
    if (id === this.pointedShip) return;
    this.pointedShip = id;
    this.askShips();
  }
  private askShips(): void {
    const asked = new Set(this.selectedShips);
    if (this.pointedShip !== null) asked.add(this.pointedShip);
    this.barPass.setAsked(asked);
  }

  setSelectedUnits(unitIds: readonly number[]): void {
    this.selectedShips = unitIds;
    this.askShips();
    // Copy in (callers may mutate their array).
    this.selectedUnitIds.length = 0;
    for (let i = 0; i < unitIds.length; i++) {
      this.selectedUnitIds.push(unitIds[i]);
    }
    if (this.selectedUnitIds.length === 0) {
      this.selectionBoxPass.hide();
    }
    // Position + color are rebuilt each frame in updateSelectionBox() from
    // lastUnits — dead units get dropped automatically.
  }

  private updateSelectionBox(): void {
    if (this.selectedUnitIds.length === 0) return;

    // Build the entries for this frame and prune dead unit IDs in place.
    const entries = this.selectionBoxEntries;
    entries.length = 0;
    const glide = this.unitPass.glide();
    let writeIdx = 0;
    for (let i = 0; i < this.selectedUnitIds.length; i++) {
      const id = this.selectedUnitIds[i];
      const unit = this.lastUnits.get(id);
      if (!unit || !unit.isActive) continue; // dead — drop
      this.selectedUnitIds[writeIdx++] = id;

      // It goes with the ship as it is drawn.
      const course = this.unitPass.courseNow(id);
      const x = unit.pos % this.mapW;
      const y = (unit.pos - x) / this.mapW;
      const at = course && placeOf(course, glide);
      const centerX = at ? at.x - 0.5 : x;
      const centerY = at ? at.y - 0.5 : y;
      // Lighten the owner's territory color by ~20% (mix toward white).
      const off = unit.ownerID * 4;
      const r = Math.min(
        1,
        this.paletteData[off] + (1 - this.paletteData[off]) * 0.3,
      );
      const g = Math.min(
        1,
        this.paletteData[off + 1] + (1 - this.paletteData[off + 1]) * 0.3,
      );
      const b = Math.min(
        1,
        this.paletteData[off + 2] + (1 - this.paletteData[off + 2]) * 0.3,
      );
      entries.push({ centerX, centerY, r, g, b });
    }
    this.selectedUnitIds.length = writeIdx;

    this.selectionBoxPass.setSelections(entries);
  }

  // ---------------------------------------------------------------------------
  // Move indicator (warship move-target chevrons)
  // ---------------------------------------------------------------------------

  showMoveIndicator(tileX: number, tileY: number, ownerID: number): void {
    const off = ownerID * 4;
    const r = Math.min(
      1,
      this.paletteData[off] + (1 - this.paletteData[off]) * 0.3,
    );
    const g = Math.min(
      1,
      this.paletteData[off + 1] + (1 - this.paletteData[off + 1]) * 0.3,
    );
    const b = Math.min(
      1,
      this.paletteData[off + 2] + (1 - this.paletteData[off + 2]) * 0.3,
    );
    this.moveIndicatorPass.show(tileX, tileY, r, g, b);
  }

  // ---------------------------------------------------------------------------
  // Render — normalized draw order
  // ---------------------------------------------------------------------------

  /** SovNation: the map keeps its last picture while something else covers
   *  it, and leaves the machine to it (the film of the game). */
  setResting(on: boolean): void {
    this.isResting = on;
  }
  private isResting = false;

  draw(): void {
    if (this.isResting) return;
    this.gpu.clock.begin();
    this.uploadTextures();
    // The globe shows all of the map, whatever the camera under it does.
    this.computeTextures(this.globePose === null ? this.inView() : null);
    this.renderFrame();
    this.gpu.clock.end();
    // The browser clears the canvas once this frame is on screen: a picture
    // of it can only be taken now.
    if (this.onNextDrawn !== null) {
      const take = this.onNextDrawn;
      this.onNextDrawn = null;
      take(this.canvas);
    }
  }

  private onNextDrawn: ((canvas: HTMLCanvasElement) => void) | null = null;

  /** Hands the map over once, as soon as its next frame is drawn. */
  onceDrawn(take: (canvas: HTMLCanvasElement) => void): void {
    this.onNextDrawn = take;
  }

  /**
   * The whole map in plain daylight, `w` pixels wide: the ground as it was
   * before anybody came, a day in May, or the countries as they stand now.
   * RGBA rows from the north down. It waits for the graphics card: for a
   * moment when nobody plays.
   */
  wholeMap(w: number, h: number, what: "ground" | "countries"): ImageData {
    const gl = this.gl;
    // What changed since the last frame goes to the graphics card first: sent
    // on the way (TerritoryPass.draw), it left the rest to be drawn on screen.
    this.uploadTextures();
    this.computeTextures(null);
    this.terrainPass.prepare();
    // North is up in a picture, and first in its rows.
    const cam = new Float32Array([
      2 / this.mapW,
      0,
      0,
      0,
      2 / this.mapH,
      0,
      -1,
      -1,
      1,
    ]);
    const target = createRenderTarget(gl, w, h);
    const picture = new ImageData(w, h);
    this.skinZoom = w / this.mapW;
    toTarget(gl, target, () => {
      if (what === "countries") {
        this.drawBaseLayer(cam);
        this.renderLand(cam);
      } else {
        gl.disable(gl.BLEND);
        // May, and no line at the polar circles.
        const may = {
          ...this.seasons(),
          ...seasonsAt(null),
          forever: ALWAYS_SNOW,
        };
        this.terrainPass.draw(cam, this.screenZoom(), may, false);
      }
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, picture.data);
    });
    this.skinZoom = null;
    gl.deleteFramebuffer(target.fbo);
    gl.deleteTexture(target.tex);
    for (let i = 3; i < picture.data.length; i += 4) picture.data[i] = 255;
    return picture;
  }

  /** Everybody's submarines show, under water too (the solo test panel). */
  setSeeAll(on: boolean): void {
    this.unitPass.setSeeAll(on);
  }

  private uploadTextures(): void {
    if (this.inSpawnPhase) {
      this.territoryPass.flushAllDripBuckets();
    } else {
      this.territoryPass.drainDripBucket();
    }
    // Full uploads need a full border recompute; scatter uploads already
    // pushed per-tile border patches via the wired `borderPatchConsumer`.
    const sent = this.territoryPass.flushTileTexture();
    if (sent !== "none") this.armyTintPass.landTaken();
    if (sent === "full") {
      this.borderPass.markGlobalDirty();
      this.borderSquares.recount();
      this.defenseCoveragePass.markDirty();
    }
    this.trailPass.flushTexture();
    this.frost?.update(this.gameSeconds());
    this.heatManager.updateHeat();
  }

  /** `view`: the part of the map to be drawn, tiles; null for all of it. */
  private computeTextures(view: Area | null): void {
    if (this.settings.passEnabled.borderCompute) this.borderPass.draw(view);
    // Re-stamp defense coverage if posts/territory changed (dirty-gated).
    // Leaves the default framebuffer bound; renderFrame resets the viewport.
    this.defenseCoveragePass.draw();
  }

  /**
   * Whether day, night and the fallout's glow are drawn. Off at the lowest
   * quality: always plain daylight.
   */
  setLights(on: boolean): void {
    this.lights = on;
  }

  /**
   * Screen pixels per tile. What a pass sizes or hides by zoom must not change
   * with the quality's scale, so passes get this, never `camera.zoom`.
   */
  private screenZoom(): number {
    return this.skinZoom ?? this.camera.zoom / renderScale();
  }
  /** The zoom to draw at while the map goes on the globe, not on screen. */
  private skinZoom: number | null = null;

  /**
   * Shaders and textures for the globe, ahead of time so that the map never
   * stops as it starts to curl. For the map of the whole Earth only.
   */
  prepareGlobe(): void {
    this.globePass ??= new GlobePass(
      this.gl,
      this.mapW,
      this.mapH,
      () => this.terrainBytesTex,
    );
  }

  /** The globe to show, in canvas pixels; null for the flat map alone. */
  setGlobe(pose: GlobePose | null): void {
    this.globePose = pose;
  }

  /** What falls on the screen now, for the ear; null when no sky is drawn. */
  skyInView(): SkyInView | null {
    return this.skyPass.inView();
  }

  /** What the sky does over a tile; null when no sky is drawn. */
  skyAt(x: number, y: number): SkyAt | null {
    return this.skyPass.at(x, y);
  }

  /** The building whose token or picture is there; null on the globe. */
  buildingAt(x: number, y: number): number | null {
    if (this.globePose !== null) return null;
    const zoom = this.screenZoom() / displayDpr();
    const token = this.structurePass.at(x, y, zoom);
    if (token !== null || this.altView) return token;
    const thing = this.standingAt(x, y);
    return thing !== null && thing.site >= 0 && thing.what !== "wild"
      ? thing.site
      : null;
  }

  /** The animal drawn there, or at most `within` tiles away. */
  beastAt(x: number, y: number, within: number): Sighting | null {
    return this.beastsPass.at(x, y, within);
  }

  /** What a war has left on a tile; null when none of it is drawn. */
  traceAt(x: number, y: number): Trace | null {
    if (this.altView || this.globePose !== null) return null;
    return this.tracesPass.markAt(x, y);
  }

  /** What the season has laid on a tile: a flood, a dry river, a fire. */
  laidAt(x: number, y: number): Laid {
    return this.seasonsPass.at(x, y);
  }

  /** Told of each flash of lightning as it is drawn. */
  onLightning(listener: ((strike: Strike) => void) | null): void {
    this.skyPass.onStrike = listener;
  }

  private renderFrame(): void {
    this.lit = this.isLightCompositingActive();
    this.terrainPass.prepare();
    const pose = this.globePose;
    if (pose === null) {
      this.renderFlat();
      return;
    }
    this.skyPass.hide();
    // At both ends of the change, the sheet melts into the flat map.
    if (pose.sheet < 1) this.renderFlat();
    else this.beastsPass.hide();
    if (pose.sheet > 0) this.renderGlobe(pose);
  }

  /** Who has what, and nothing else (Space): flat land, borders, names, and
   *  the pins of everybody's buildings. */
  private renderStudy(): void {
    const { gl } = this;
    const cam = this.camera.getMatrix();
    const zoom = this.screenZoom();
    const pe = this.settings.passEnabled;
    this.placesPass.hide();
    this.naturePass?.hide();
    this.beastsPass.hide();
    this.skyPass.hide();
    this.resizeSceneTargetIfNeeded(this.canvas.width, this.canvas.height);
    this.studyMap.show(cam, zoom / displayDpr(), this.sceneTarget);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    this.spawnOverlayPass.draw(cam);
    this.unitPass.setZoom(zoom);
    if (pe.unit) {
      this.unitPass.drawGround(cam, true);
      this.unitPass.drawPlanes(cam, true);
    }
    // What an order in hand shows.
    this.samRadiusPass.draw(cam);
    this.rangeCirclePass.draw(cam);
    this.nukeTrajectoryPass.draw(cam);
    this.crosshairPass.draw(cam);
    if (pe.structure) this.structurePass.draw(cam, zoom, null);
    this.updateSelectionBox();
    this.selectionBoxPass.draw(cam, this.frameTick);
    this.moveIndicatorPass.draw(cam, zoom);
    // Bombs are never hidden.
    this.nukeTelegraphPass.draw(cam);
    if (pe.trail) this.trailPass.draw(cam);
    if (pe.unit) this.unitPass.drawMissiles(cam, true);
    if (pe.fx) {
      this.fxPass.tick();
      this.fxPass.draw(cam, zoom);
    }
    if (this.gridView) this.coordinateGridPass.draw(cam, zoom);
    if (pe.name) this.namePass.draw(cam, 1, true);
    // Over the names: the line under each says all that the country owns.
    const css = zoom / displayDpr();
    this.studyMarks.draw(
      cam,
      { zoom: css, mine: this.localPlayerID, ...this.studyMap.focus() },
      this.structurePass,
      (at) => {
        const view = this.camera.getWorldBounds(0, this.namesBounds);
        const scale = Math.hypot(cam[0], cam[3]);
        return [...this.namePass.plates((scale * at) / css, view)];
      },
    );
    gl.disable(gl.BLEND);
  }

  private renderFlat(): void {
    if (this.altView) {
      this.renderStudy();
      return;
    }
    const cam = this.camera.getMatrix();
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    if (this.altView) {
      this.placesPass.hide();
      this.naturePass?.hide();
      this.beastsPass.hide();
    } else {
      const view = this.camera.getWorldBounds(0, this.effectBounds);
      this.placesPass.prepare(view, this.screenZoom(), this.gameSeconds());
      this.seaPass.prepare(view, this.screenZoom());
      this.naturePass?.prepare(view, this.screenZoom());
      this.beastsPass.prepare(
        view,
        this.screenZoom(),
        this.nightCompositePass.daylight(this.lit),
      );
    }
    const compositingActive =
      this.lit &&
      !this.nightCompositePass.isFullDayInView(cam, this.mapW, this.mapH);

    // Choosing where to start, or reading who is who: a clear sky. Only the
    // Earth has a climate.
    const clear = this.altView || this.inSpawnPhase || !this.polar;
    if (clear || this.globePose !== null) {
      this.skyPass.hide();
    } else {
      this.skyPass.prepare(
        this.camera.getWorldBounds(0, this.effectBounds),
        this.gameSeconds(),
        { seasons: this.config.seasons(), shift: this.config.seasonShift() },
        this.nightCompositePass.daylight(this.lit),
      );
    }

    this.keepPictures(cam);
    if (compositingActive) {
      this.resizeSceneTargetIfNeeded(cw, ch);
      const sceneTex = toTarget(this.gl, this.sceneTarget, () =>
        this.drawBaseLayer(cam),
      );
      const lightTex = this.lightmapPass.draw(cam, cw, ch, this.frameTick);
      this.globePass?.lightsLost();
      toScreen(this.gl, cw, ch, () =>
        this.nightCompositePass.draw(
          sceneTex,
          lightTex,
          cam,
          this.mapW,
          this.mapH,
        ),
      );
    } else {
      toScreen(this.gl, cw, ch, () => this.drawBaseLayer(cam));
    }

    this.renderOverlays(cam, this.screenZoom());
  }

  /** Paints aside the layers that would be painted for nothing on screen. */
  private keepPictures(camera: Float32Array): void {
    const { width, height } = this.canvas;
    const sight = { camera, width, height };
    const zoom = this.screenZoom();
    if (this.settings.passEnabled.terrain) {
      this.terrainPass.keep(sight, zoom, this.seasons(), this.altView);
    }
    if (!this.altView) {
      const view = this.camera.getWorldBounds(0, this.effectBounds);
      this.armyTintPass.keep(sight, view, zoom, performance.now());
    }
  }

  /** SovNation globe: the land and its countries on a ball, seen from space. */
  private renderGlobe(pose: GlobePose): void {
    this.prepareGlobe();
    const globe = this.globePass!;
    const perCss = renderDpr();
    const [r, g, b] = hexToRgb(this.settings.terrain.backgroundColor) ?? [
      60, 60, 60,
    ];
    // What burns anywhere is seen from up there.
    this.effects.watch(
      { minX: 0, minY: 0, maxX: this.mapW, maxY: this.mapH },
      (pose.scale * 2 * Math.PI) / this.mapW / perCss,
    );
    const mine = this.globeNames;
    let home: GlobeScene["home"] = null;
    for (const at of mine.names.values()) {
      if (mine.statics.get(at.playerID)?.smallID !== mine.mine) continue;
      home = mine.mine > 0 ? at : null;
      break;
    }
    const scene: GlobeScene = {
      pose,
      viewW: this.canvas.width,
      viewH: this.canvas.height,
      perCss,
      style: currentDa(),
      sun: this.inSpawnPhase
        ? { mode: "off" }
        : sunFor(
            this.dayNightMode,
            new Date(),
            this.gameSeconds(),
            this.seasons().year,
          ),
      flatNight: this.lights,
      level: prefersReducedMotion() ? "least" : this.effectLevel,
      home,
      flatBg: [r / 255, g / 255, b / 255],
      names: mine,
      war: this.effects.seenFromSpace(),
    };
    globe.refresh(scene, {
      skin: (whole, w) => {
        this.skinZoom = w / this.mapW;
        if (this.altView) this.studyMap.draw(whole, this.skinZoom);
        else {
          this.drawBaseLayer(whole);
          this.renderLand(whole);
        }
        this.skinZoom = null;
      },
      lights: (whole, w, h) =>
        this.lightmapPass.draw(whole, w, h, this.frameTick),
    });
    toScreen(this.gl, scene.viewW, scene.viewH, () => globe.draw(scene));
  }

  /** Whether this frame has a night. */
  private lit = false;

  /** 1 by day, 0 by night, for the tile at (x, y). */
  private dayAt(x: number, y: number): number {
    const light = this.nightCompositePass.daylight(this.lit);
    return lightAt(light, x / this.mapW, y / this.mapH);
  }

  private isLightCompositingActive(): boolean {
    if (!this.lights && !isSunHeld()) {
      this.nightCompositePass.setSun({ mode: "off" });
      return false;
    }
    // Choosing where to start: the whole world in daylight, so no half of
    // it hides in the night while the player reads the map.
    this.nightCompositePass.setSun(
      this.inSpawnPhase
        ? { mode: "off" }
        : sunFor(
            this.dayNightMode,
            new Date(),
            this.gameSeconds(),
            this.seasons().year,
          ),
    );
    return (
      this.settings.lighting.enabled || this.nightCompositePass.isSunActive()
    );
  }

  // SovNation day/night: the player's mode, kept in sync with the setting.
  private dayNightMode: DayNightMode = loadDayNightMode();
  // The cycle runs on game time, so it stops when the game is paused: ten
  // ticks a second, as evenly as the units go.
  private sunTick = 0;
  /** The last tick the effects lived through (a frame can repeat one). */
  private effectsTick = -1;
  private followedTick = -1;
  private gameSeconds(): number {
    return Math.max(0, this.unitPass.gameTime() / 10);
  }
  private readonly onDayNight = (e: Event) => {
    this.dayNightMode = (e as CustomEvent<DayNightMode>).detail;
  };

  private resizeSceneTargetIfNeeded(cw: number, ch: number): void {
    if (this.sceneTarget.w === cw && this.sceneTarget.h === ch) return;
    this.sceneTarget.w = cw;
    this.sceneTarget.h = ch;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTarget.tex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      cw,
      ch,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
  }

  private drawBaseLayer(cam: Float32Array): void {
    this.unitPass.setZoom(this.screenZoom());
    if (this.unitPass.look({ ...this.inView() })) {
      this.barPass.updateBars(this.lastUnits);
      this.pointLightPass.updateLights(this.lastUnits, this.sunTick);
    }
    const gl = this.gl;
    const pe = this.settings.passEnabled;
    const [bgR, bgG, bgB] = hexToRgb(this.settings.terrain.backgroundColor) ?? [
      60, 60, 60,
    ];
    gl.clearColor(bgR / 255, bgG / 255, bgB / 255, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.BLEND);
    const seasons = this.seasons();
    this.placesPass.setSeasons(seasons);
    this.naturePass?.setSeasons(seasons);
    // What was kept is for the screen, not for the globe's own picture.
    const kept =
      pe.terrain && this.skinZoom === null && this.terrainPass.drawKept(cam);
    if (pe.terrain && !kept) {
      this.terrainPass.draw(cam, this.screenZoom(), seasons, this.altView);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    // Map layers sit between terrain and territory. Alt view hides the land
    // ones so the terrain underneath shows.
    for (const layerPass of this.mapLayerPasses.values()) {
      if (this.altView && layerPass.placement === 0) continue;
      layerPass.draw(cam);
    }
    if (this.skinZoom === null && !this.altView) {
      this.seaPass.setSeasons(seasons);
      this.seaPass.draw(cam, this.screenZoom(), renderScale());
    }
    if (pe.territory) {
      this.territoryPass.setHeatTex(this.heatManager.getHeatTex());
      this.territoryPass.draw(cam);
    }
    // From space a town is its lights: its streets are for the map.
    if (this.skinZoom === null) {
      this.naturePass?.draw(cam);
      this.placesPass.drawGround(cam);
    }
    if (!this.altView) {
      this.influencePass.drawLand(
        cam,
        this.screenZoom(),
        this.inView(),
        this.gameSeconds(),
        this.nightCompositePass.daylight(this.lit),
      );
    }
  }

  /** The part of the map on screen, tiles. */
  private inView(): Area {
    return this.skinZoom === null
      ? this.camera.getWorldBounds(0, this.effectBounds)
      : { minX: 0, minY: 0, maxX: this.mapW, maxY: this.mapH };
  }

  /** What colours the land itself, up to the borders. */
  private renderLand(cam: Float32Array): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // The ground as the season left it, under all that is drawn on it.
    if (this.skinZoom === null && !this.altView && !this.inSpawnPhase) {
      const seconds = this.gameSeconds();
      this.seasonsPass.drawGround(
        cam,
        this.screenZoom(),
        this.camera.getWorldBounds(0, this.effectBounds),
        seconds,
        this.seasons(),
        () =>
          this.config.seasons()
            ? mudAt(seconds * 10, this.config.seasonShift())
            : null,
        this.nightCompositePass.daylight(this.isLightCompositingActive()),
      );
      // Over the bed of the rivers that have run dry.
      this.iceMarchPass.draw(
        cam,
        this.screenZoom(),
        this.inView(),
        seconds,
        this.nightCompositePass.daylight(this.isLightCompositingActive()),
      );
    }
    this.spawnOverlayPass.draw(cam);
    // World events tint the land under the borders and units.
    if (!this.altView) this.worldEventPass.draw(cam);
    // The living army: a darker shade of each country where its troops are.
    if (!this.altView) {
      this.armyTintPass.draw(
        cam,
        this.screenZoom(),
        performance.now(),
        this.skinZoom === null,
      );
    }
    // The clouds' shade, on the land and never on the globe's own picture.
    if (this.skinZoom === null) this.skyPass.drawShade(cam, this.screenZoom());
    this.regionHighlightPass.draw(cam);
    if (!this.altView) this.frontHoverPass.draw(cam);
    if (!this.altView) {
      const now = this.gameSeconds();
      this.risingPass.draw(cam, this.screenZoom(), this.inView(), now);
    }
    if (this.settings.passEnabled.borderStamp) this.borderStampPass.draw(cam);
    // What long wars leave on the ground, and on the border itself.
    if (this.skinZoom === null && !this.altView) {
      this.tracesPass.draw(
        cam,
        this.screenZoom(),
        this.effectsTick,
        this.nightCompositePass.daylight(this.lit),
        this.seasonsPass.laidOver(this.screenZoom(), this.gameSeconds()),
      );
    }
    if (!this.altView) {
      const now = this.gameSeconds();
      this.bountyPass.draw(cam, this.screenZoom(), this.inView(), now);
      this.sealPass.draw(cam, this.screenZoom(), this.inView(), now);
    }
  }

  private renderOverlays(cam: Float32Array, zoom: number): void {
    const gl = this.gl;
    const pe = this.settings.passEnabled;

    this.renderLand(cam);
    // Over the border line, which runs along the same shore tiles.
    if (!this.altView) {
      const tilePx = this.screenZoom();
      this.gunWatersPass.draw(
        cam,
        tilePx / displayDpr(),
        tilePx,
        this.gameSeconds(),
      );
      this.coastalWallPass.draw(cam);
    }
    // Tracks go through a coastal wall as through a gate.
    const laid = this.altView
      ? null
      : this.seasonsPass.laidOver(this.screenZoom(), this.gameSeconds());
    if (pe.railroad) {
      const light = this.nightCompositePass.daylight(this.lit);
      this.railroadPass.draw(
        cam,
        zoom,
        (shows) => this.placesPass.drawDecks(cam, shows, light),
        laid,
      );
    }
    // Under the trees, the armies and the names.
    this.beastsPass.draw(cam);
    // Smoke and storms pass behind the buildings: what one owns stays plain.
    if (this.skinZoom === null && !this.altView && !this.inSpawnPhase) {
      const view = this.camera.getWorldBounds(0, this.effectBounds);
      const seconds = this.gameSeconds();
      this.seasonsPass.drawSmoke(cam, this.screenZoom(), view, seconds);
      this.stormsPass.draw(
        cam,
        this.screenZoom(),
        view,
        seconds,
        this.nightCompositePass.daylight(this.isLightCompositingActive()),
      );
      for (const flash of this.stormsPass.flashes(seconds)) {
        this.skyPass.flash(flash);
      }
    }
    this.placesPass.drawStanding(
      cam,
      this.nightCompositePass.daylight(this.lit),
      this.gameSeconds(),
      this.influences,
      laid,
    );
    if (this.skinZoom === null && !this.altView) {
      this.countriesPass.draw(
        cam,
        this.screenZoom(),
        this.gameSeconds(),
        this.nightCompositePass.daylight(this.lit),
      );
    }
    this.skyPass.drawFall(cam, zoom);
    this.zonePass.draw(cam, this.screenZoom());
    if (!this.altView) {
      this.wonderPass.draw(cam, zoom, this.gameSeconds() * 10);
    }
    if (pe.fx && !this.altView) this.effects.drawLow(cam, zoom);
    if (pe.unit) this.unitPass.drawTrains(cam);
    this.placesPass.drawGates(
      cam,
      this.nightCompositePass.daylight(this.lit),
      this.gameSeconds(),
    );
    this.placesPass.drawRoofs(
      cam,
      this.nightCompositePass.daylight(this.lit),
      this.gameSeconds(),
      this.influences,
    );
    // Under ships and planes, over the armies.
    if (pe.structure) {
      const names = pe.name && !this.altView;
      const view = this.camera.getWorldBounds(0, this.namesBounds);
      const covered = names ? this.namePass.covered(cam, view) : NOTHING;
      this.structurePass.draw(cam, zoom, covered);
      this.structureLevelPass.draw(cam, zoom);
    }
    if (pe.unit) {
      this.unitPass.drawGround(cam);
      this.unitPass.drawPlanes(cam);
    }
    this.bridgePass.draw(
      cam,
      this.screenZoom(),
      this.nightCompositePass.daylight(this.lit),
      this.gameSeconds(),
    );
    if (pe.falloutBloom && this.lights)
      this.bloomPass.draw(cam, this.frameTick);
    this.samRadiusPass.draw(cam);
    this.rangeCirclePass.draw(cam);
    this.nukeTrajectoryPass.draw(cam);
    this.crosshairPass.draw(cam);
    // Small-player glow draws after structures so buildings can't hide it.
    this.smallPlayerGlowPass.draw(cam);
    if (pe.bar) this.barPass.draw(cam, zoom, this.unitPass.glide());
    this.hullMarksPass.draw(cam, zoom, this.unitPass.glide());
    this.updateSelectionBox();
    this.selectionBoxPass.draw(cam, this.frameTick);
    this.moveIndicatorPass.draw(cam, zoom);
    this.nukeTelegraphPass.draw(cam);
    if (pe.trail) this.trailPass.draw(cam);
    // Spiral vortexes sit above the plain trails, below the missiles that
    // trail them. Skipped in alt view — the strategic overlay stays effects-free.
    if (!this.altView) this.spiralRibbonPass.draw(cam);
    if (pe.unit) this.unitPass.drawMissiles(cam);

    if (pe.fx) {
      this.fxPass.tick();
      this.fxPass.draw(cam, zoom);
      if (!this.altView) {
        const view = this.camera.getWorldBounds(0, this.effectBounds);
        this.effects.draw(cam, view, zoom);
      }
    }

    // Grid shows on either trigger; names hide only under alt-view (space
    // hold), not under the persistent M-key gridView toggle.
    if (this.gridView || this.altView) this.coordinateGridPass.draw(cam, zoom);
    if (pe.name && !this.altView)
      this.namePass.draw(cam, this.nightCompositePass.getAmbient());

    // World text (attack-troop labels, popups, ghost cost) draws on top of
    // player names so attack callouts aren't hidden behind a centered name.
    const textBounds = this.camera.getWorldBounds(100, this.textBoundsScratch);
    this.placeShipName(zoom / displayDpr());
    this.worldTextPass.tick(zoom, textBounds);
    this.worldTextPass.draw(cam, zoom);

    gl.disable(gl.BLEND);
  }

  // ---------------------------------------------------------------------------
  // Map-layer management
  // ---------------------------------------------------------------------------

  /**
   * Create map-layer passes from the loaded layer data.  Called once at game
   * start (and again after context restore).  Layers are drawn in array order
   * between the terrain and territory passes.
   */
  setMapLayers(layers: MapLayer[], images: Map<string, ImageBitmap>): void {
    // Dispose any previous layer passes.
    for (const p of this.mapLayerPasses.values()) p.dispose();
    this.mapLayerPasses.clear();
    this.paintedFrom.clear();
    this.storedLayers = layers;
    this.storedLayerImages = images;

    if (!this.terrainBytesTex) return;
    const gl = this.gl;
    const earth = earthOf(layers, images);
    this.seaPass.setEarth(earth?.sea ?? null);
    this.terrainPass.paint.setEarth(earth);
    if (earth !== null) this.plant();

    for (const layer of layers) {
      if (earth !== null) {
        const where = layer.placement === "water" ? "sea" : "land";
        this.paintedFrom.set(layer.id, where);
        continue;
      }
      const image = images.get(layer.id);
      if (!image) {
        console.warn(`[Renderer] Layer image "${layer.id}" not found`);
        continue;
      }
      const placement: 0 | 1 = layer.placement === "water" ? 1 : 0;
      const pass = new MapLayerPass(
        gl,
        this.terrainBytesTex,
        image,
        this.mapW,
        this.mapH,
        placement,
        layer.nukeable ?? false,
      );
      this.mapLayerPasses.set(layer.id, pass);
    }
  }

  /** The Earth is known tree by tree, other maps are not. */
  private plant(): void {
    if (this.naturePass !== null) return;
    const { gl, mapW, mapH, placesPass } = this;
    const nature = new NaturePass(
      gl,
      placesPass.materials(),
      mapW,
      mapH,
      placesPass.soil(),
      this.sights,
    );
    nature.setLevel(this.effectLevel);
    nature.setStill(prefersReducedMotion());
    if (this.armies !== null) nature.setArmy(this.armies);
    this.naturePass = nature;
    void nature.load().then((woods) => {
      if (woods !== null) placesPass.setWoods(woods);
    });
  }

  /** Toggle visibility of a single layer (driven by graphics settings). */
  setLayerVisible(layerId: string, visible: boolean): void {
    this.mapLayerPasses.get(layerId)?.setVisible(visible);
    this.shareOf(layerId).visible = visible;
    this.paintLayer(layerId);
  }

  /** Set the alpha multiplier for a single layer (0–1). */
  setLayerAlpha(layerId: string, alpha: number): void {
    this.mapLayerPasses.get(layerId)?.setAlpha(alpha);
    this.shareOf(layerId).alpha = alpha;
    this.paintLayer(layerId);
  }

  private readonly shares = new Map<
    string,
    { visible: boolean; alpha: number }
  >();

  private shareOf(layerId: string): { visible: boolean; alpha: number } {
    let share = this.shares.get(layerId);
    if (share === undefined) {
      share = { visible: true, alpha: 1 };
      this.shares.set(layerId, share);
    }
    return share;
  }

  /** The painting shows as much as the layers it was made from would. */
  private paintLayer(layerId: string): void {
    const where = this.paintedFrom.get(layerId);
    if (where === undefined) return;
    const usual = this.storedLayers.find((l) => l.id === layerId)?.alpha ?? 1;
    const { visible, alpha } = this.shareOf(layerId);
    this.terrainPass.paint.setShare(where, visible ? alpha / usual : 0);
  }

  /**
   * Mark tiles as destroyed for a nukeable layer.  Called when a nuke
   * detonates; batches all tile updates into a single GPU upload.
   */
  markLayerTilesDestroyed(layerId: string, tileIndices: number[]): void {
    this.mapLayerPasses.get(layerId)?.markTilesDestroyed(tileIndices);
    if (this.paintedFrom.get(layerId) === "land") {
      this.terrainPass.paint.blast(tileIndices);
      this.naturePass?.blasted(tileIndices);
    }
  }

  /**
   * Bulk-destroy tiles for a nukeable layer (used when replaying or restoring
   * state).
   */
  setLayerDestroyedMask(layerId: string, mask: Uint8Array): void {
    this.mapLayerPasses.get(layerId)?.updateDestroyedMask(mask);
    if (this.paintedFrom.get(layerId) === "land") {
      this.terrainPass.paint.setBlasted(mask);
      this.naturePass?.restore(mask);
    }
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * @param releaseContext Also drop the WebGL context itself. Must be false
   *   when disposing *because* the context was lost — see the call in
   *   MapRenderer.handleContextLost.
   */
  dispose({ releaseContext = true }: { releaseContext?: boolean } = {}): void {
    this.stopLoop();
    for (const p of this.mapLayerPasses.values()) p.dispose();
    this.mapLayerPasses.clear();
    if (this.terrainBytesTex) {
      this.gl.deleteTexture(this.terrainBytesTex);
      this.terrainBytesTex = null;
    }
    this.gpu.clock.dispose();
    this.terrainPass.dispose();
    this.territoryPass.dispose();
    this.trailPass.dispose();
    this.spiralRibbonPass.dispose();
    this.borderStampPass.dispose();
    this.borderPass.dispose();
    this.defenseCoveragePass.dispose();
    this.bloomPass.dispose();
    this.pointLightPass.dispose();
    this.falloutLightPass.dispose();
    this.lightmapPass.dispose();
    this.nightCompositePass.dispose();
    window.removeEventListener("sov-day-night", this.onDayNight);
    this.heatManager.dispose();
    this.affiliationPalette.dispose();
    this.studyMap.dispose();
    this.studyMarks.dispose();
    this.coordinateGridPass.dispose();
    this.spawnOverlayPass.dispose();
    this.smallPlayerGlowPass.dispose();
    this.railroadPass.dispose();
    this.rangeCirclePass.dispose();
    this.zonePass.dispose();
    this.worldEventPass.dispose();
    this.influencePass.dispose();
    this.bountyPass.dispose();
    this.iceMarchPass.dispose();
    this.sealPass.dispose();
    this.risingPass.dispose();
    this.influences.dispose();
    this.wonderPass.dispose();
    this.skyPass.dispose();
    this.tracesPass.dispose();
    this.seasonsPass.dispose();
    this.stormsPass.dispose();
    this.countriesPass.dispose();
    this.regionHighlightPass.dispose();
    this.frontHoverPass.dispose();
    this.coastalWallPass.dispose();
    this.gunWatersPass.dispose();
    this.placesPass.dispose();
    this.seaPass.dispose();
    this.naturePass?.dispose();
    this.beastsPass.dispose();
    this.bridgePass.dispose();
    this.armyTintPass.dispose();
    this.globePass?.dispose();
    this.offReducedMotion();
    this.effects.dispose();
    this.samRadiusPass.dispose();
    this.crosshairPass.dispose();
    this.structurePass.dispose();
    this.structureLevelPass.dispose();
    this.unitPass.dispose();
    this.namePass.dispose();
    this.fxPass.dispose();
    this.worldTextPass.dispose();
    this.selectionBoxPass.dispose();
    this.moveIndicatorPass.dispose();
    this.nukeTrajectoryPass.dispose();
    this.nukeTelegraphPass.dispose();
    this.barPass.dispose();
    this.hullMarksPass.dispose();
    disposeGPUResources(this.gl, this.res);
    this.gl.deleteTexture(this.paletteTex);
    this.gl.deleteTexture(this.effectTex);
    this.frost?.dispose();
    this.gl.deleteTexture(this.patternMetaTex);
    this.gl.deleteTexture(this.patternDataTex);
    this.gl.deleteTexture(this.skinLayerTex);
    this.gl.deleteTexture(this.skinAnchorTex);
    this.skinAtlas.dispose();
    this.gl.deleteFramebuffer(this.sceneTarget.fbo);
    this.gl.deleteTexture(this.sceneTarget.tex);
    this.lastUnits = new Map();
    this.lastStructures = new Map();
    // Deleting GL resources isn't enough — the context itself counts against
    // the browser's WebGL context limit until it's GC'd, which is unreliable
    // on mobile. Explicitly drop it so repeated game starts don't overflow.
    if (releaseContext) {
      this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }
}

/** The pictures the Earth is painted from, when these layers are they. */
function earthOf(
  layers: readonly MapLayer[],
  images: ReadonlyMap<string, ImageBitmap>,
): EarthPictures | null {
  const of = (placement: MapLayer["placement"]) =>
    images.get(layers.find((l) => l.placement === placement)?.id ?? "");
  const land = of("land");
  const sea = of("water");
  const altitude = images.get(ALTITUDE);
  if (land === undefined || sea === undefined || altitude === undefined) {
    return null;
  }
  return { land, sea, altitude };
}
