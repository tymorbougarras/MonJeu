/**
 * UnitPass — the mobile units: ships, planes, trains, missiles, and the
 * medals that stand for the ships and bombers seen from afar.
 *
 * Every unit is a little top-down picture photographed in advance for 32
 * headings and three sizes (scripts/sovnation/unit_atlas.py): the light comes
 * from the same side whichever way it goes, and nothing is rotated here. The
 * atlas holds materials and light; the shader gives them their colours, and
 * goes smoothly from one picture to the next as a unit turns.
 *
 * Two instanced draw calls per frame (three while something sinks or falls) —
 * ground units and missiles are split into separate buffers for correct layer
 * ordering:
 *   Ground/sea (boats, planes, trains) → rendered below structures
 *   Missiles (nukes, shells, SAM, MIRV warheads) → rendered above structures
 *
 * Seen from near, the planes are PlanePass's: they lean, and leave a white
 * thread behind them (ContrailPass.ts).
 *
 * Data flow:
 *   FrameSnapshot.units → filter by typeToAtlasIdx → instance VBO → GPU,
 *   once a tick, in three goes that may each wait for a picture of its own
 *   (Upload.ts): where trains and planes are to be (planTraffic), all that
 *   moves at once (updateUnits), the threads behind planes (leaveThreads);
 *   the shader glides each unit from its last place to the next
 *   (Glide.ts; Courses.ts says which: not quite the tiles the game has it on).
 *   Shells emit 2 instances to match the live game's 2-pixel trail.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { CARRIER_SERVICE_HEALTH } from "@sovnation/engine-lib/game/Balance";
import { FLEET } from "@sovnation/engine-lib/sea/Hulls";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { type KnownWays, NO_WAYS } from "../../../view/MotionPlanResolver";
import { moversOf, unitsOfType } from "../../frame/UnitStates";
import type { RendererConfig, UnitState } from "../../types";
import {
  TrainType,
  UT_AIRCRAFT_CARRIER,
  UT_SUBMARINE,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CRUISE_MISSILE,
  UT_EMP_MISSILE,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_WARSHIP,
} from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { Guest } from "../influence/convoy";
import type { RenderSettings } from "../RenderSettings";
import unitFragSrc from "../shaders/unit/unit.frag.glsl?raw";
import unitVertSrc from "../shaders/unit/unit.vert.glsl?raw";
import { type Course, Courses, putCourse, type Road } from "../units/Courses";
import { Flights, type Flying, type Strip, type Touch } from "../units/Flights";
import {
  type Fade,
  Fades,
  type Glide,
  type Handover,
  STILL,
} from "../units/Glide";
import { Rails, type Smoke, type Vehicle } from "../units/Rails";
import { type Rect, Scope } from "../units/Scope";
import { TickClock } from "../units/TickClock";
import { drawnSize, UNIT_LOOKS } from "../units/UnitLooks";
import { healthLeft, wearOf } from "../units/Wear";
import { Ending, type Wreck, Wrecks } from "../units/Wrecks";
import {
  getPaletteSize,
  MAX_TRAIL_COLORS,
  TRAIN_EFFECT_BLOCK,
  WARSHIP_EFFECT_BLOCK,
} from "../utils/ColorUtils";
import { displayDpr } from "../utils/Dpr";
import { effectPixel } from "../utils/EffectPixel";
import { createProgram, shaderSrc } from "../utils/GlUtils";
import { withPictures } from "../utils/UnitShaders";
import { ContrailPass } from "./ContrailPass";
import { PlanePass, PLANES } from "./PlanePass";
import { TrainPass } from "./TrainPass";
import { type Wake, WakePass, WakePower } from "./WakePass";

const unitAtlasUrl = assetUrl("atlases/unit-atlas.png");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const UNIT_ORDER = Object.keys(UNIT_LOOKS);

const ATLAS_COLS = UNIT_ORDER.length;
/** The atlas's other numbers (unit_atlas.py): directions, side of a medal. */
const HEADINGS = 32;
const MEDAL_CELL = 28;

/** The big bombs wear a halo. */
const GLOW_FIRST_COL = UNIT_ORDER.indexOf(UT_HYDROGEN_BOMB);
const GLOW_LAST_COL = UNIT_ORDER.indexOf(UT_MIRV);
/** Pixels across a halo. */
const GLOW_CELLS = 44;

/** Atlas column of the warship — gates the warship cosmetic effect. */
const WARSHIP_COL = UNIT_ORDER.indexOf(UT_WARSHIP);

/** Where a unit of ordinary size would measure less than this many CSS
 *  pixels, medals take over, the second number of pixels across: half of
 *  MEDAL_CELL, so that they stay sharp. */
const MEDAL_BELOW_PX = 18;
/** Trains are made ready to be seen from this many times farther on. */
const SOON = 1.6;
/** From here on, a screen pixel takes in so many of a picture, even of the
 *  smallest, that a few points of it are enough. Trains and planes, that are
 *  seen from near, always get all of them. */
const TINY = 1.35;
const NEVER = 1e3;
const MEDAL_PX = 14;

/** First atlas column of the train sprites (engine, carriage, loaded
 *  carriage are contiguous) — gates the train cosmetic effect. */
const TRAIN_FIRST_COL = UNIT_ORDER.indexOf("TrainEngine");

// ---------------------------------------------------------------------------
// Instance data layout
// ---------------------------------------------------------------------------

/**
 * Per-instance data (64 bytes):
 *   twelve floats: how it glides (putCourse)
 *   float ownerID, how much of it is there as the tick comes and at its end
 *   uint8 atlas column, flags, two numbers of its own. The flags: what it is
 *   doing in the low four bits, how hurt it is (units/Wear.ts) in the next
 *   two. The numbers: its id, so that no two ships side by side wear the same
 *   scars nor blink together, and how far gone a wreck is
 */
const FLOATS_PER_INSTANCE = 16;
const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;

/** Flag values — passed as uint8, received as float in the shader. */
const FLAGS = {
  FLAG_NORMAL: 0,
  FLAG_FLICKER: 1,
  FLAG_ANGRY: 2,
  FLAG_TRADE_FRIENDLY: 3,
  FLAG_RETREATING: 4,
  FLAG_FLICKER_UNTARGETABLE: 5,
  FLAG_TRADE_SELF: 6,
  /** A carrier that launches nothing: hurt, repairing or just captured. */
  FLAG_OUT_OF_SERVICE: 7,
  /** A submarine under water, seen by its own side only. */
  FLAG_SUBMERGED: 8,
  /** Wrecks (Wrecks.ts), last. */
  FLAG_SINKS: 9,
  FLAG_FALLS: 10,
  FLAG_DIVES: 11,
  FLAG_BREAKS: 12,
  FLAG_LEAVES: 13,
  FLAG_STAYS: 14,
} as const;

const WRECK_FLAGS: Readonly<Record<Ending, number>> = {
  [Ending.Sinks]: FLAGS.FLAG_SINKS,
  [Ending.Falls]: FLAGS.FLAG_FALLS,
  [Ending.Dives]: FLAGS.FLAG_DIVES,
  [Ending.Breaks]: FLAGS.FLAG_BREAKS,
  [Ending.Leaves]: FLAGS.FLAG_LEAVES,
  [Ending.Stays]: FLAGS.FLAG_STAYS,
};

/** Whether a carrier launches nothing for now (Airlift.isCarrierInService). */
export function outOfService(u: UnitState, hull: number, now: number): boolean {
  return (
    u.retreating ||
    (u.health !== null && u.health < hull * CARRIER_SERVICE_HEALTH) ||
    (u.conversionEnd ?? 0) > now
  );
}

/** Atlas column indices for train sub-types (resolved from trainType + loaded) */
const TRAIN_ENGINE_COL = UNIT_ORDER.indexOf("TrainEngine");
const TRAIN_CARRIAGE_COL = UNIT_ORDER.indexOf("TrainCarriage");
const TRAIN_CARRIAGE_LOADED_COL = UNIT_ORDER.indexOf("TrainCarriageLoaded");

/** Where an airport has its runways (PlaceMap.runways). */
type Runways = (airport: number) => readonly Strip[];

/** Missile/projectile types — rendered on top of structures in the layer order.
 *  Ground/sea units (boats, trains) render below structures. */
const MISSILE_TYPES: ReadonlySet<string> = new Set([
  UT_CRUISE_MISSILE,
  UT_EMP_MISSILE,
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_MIRV_WARHEAD,
]);

type Uniforms = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

const UNIFORMS = [
  "uCamera",
  "uShadow",
  "uGlide",
  "uPart",
  "uTime",
  "uUnitSize",
  "uZoom",
  "uDpr",
  "uLook",
  "uFlickerSpeed",
  "uAngryColor",
  "uAltView",
  "uPassing",
  "uSelfColor",
  "uAllyColor",
  "uGlowScale",
  "uGlowColor",
  "uGlowStrength",
  "uGlowInner",
  "uUntargetableAlpha",
] as const;

const PLANE_TYPES: ReadonlySet<string> = new Set(PLANES);
const SHIPS: ReadonlySet<string> = new Set([
  UT_AIRCRAFT_CARRIER,
  UT_WARSHIP,
  UT_SUBMARINE,
  UT_TRANSPORT,
  UT_TRADE_SHIP,
]);
/** CSS pixels a tile under which ships leave no wake. */
const WAKE_ZOOM = 1.1;
/** They are whole from this zoom on; how much of them shows at that one. */
const WAKE_WHOLE = 2.8;
const WAKE_FAR = 0.35;
/** Tiles a tick a ship makes along its own axis to leave one. */
const ADVANCES = 0.12;

// ---------------------------------------------------------------------------
// Helper: create a VAO for instanced unit rendering
// ---------------------------------------------------------------------------

function createUnitVao(
  gl: WebGL2RenderingContext,
  quadBuf: WebGLBuffer,
  instanceBuf: WebGLBuffer,
): WebGLVertexArrayObject {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);

  // Attribute 0: unit quad [0,0]->[1,1]
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Attributes 1 to 5: the instance's
  for (let i = 1; i <= 5; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
  }
  readFrom(gl, instanceBuf, 0);

  gl.bindVertexArray(null);
  return vao;
}

/** The vertex array that is bound reads its instances from this one on. */
function readFrom(
  gl: WebGL2RenderingContext,
  instanceBuf: WebGLBuffer,
  first: number,
): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
  const attribute = (i: number, n: number, type: number, at: number) => {
    const offset = first * BYTES_PER_INSTANCE + at;
    gl.vertexAttribPointer(i, n, type, false, BYTES_PER_INSTANCE, offset);
  };
  for (let i = 0; i < 3; i++) attribute(1 + i, 4, gl.FLOAT, i * 16);
  attribute(4, 3, gl.FLOAT, 48);
  attribute(5, 4, gl.UNSIGNED_BYTE, 60);
}

// ---------------------------------------------------------------------------
// UnitPass
// ---------------------------------------------------------------------------

export class UnitPass {
  private gl: WebGL2RenderingContext;
  private readonly mapW: number;
  private settings: RenderSettings;
  private program: WebGLProgram;

  private readonly u: Uniforms;
  private zoom = 1;

  private affiliationTex: WebGLTexture | null = null;
  private altView = false;

  // Ground/sea units (boats, trains) — render below structures
  private groundVao: WebGLVertexArrayObject;
  private groundBuf: DynamicInstanceBuffer;
  private groundCount = 0;
  /** Trains come first, up to here, when they are here at all. */
  private trainsTo = 0;

  // Missiles/projectiles (nukes, shells, SAM) — render above structures
  private missileVao: WebGLVertexArrayObject;
  private missileBuf: DynamicInstanceBuffer;
  private missileCount = 0;

  // What sinks, falls or dives: rebuilt every frame while there is any
  private wreckVao: WebGLVertexArrayObject;
  private wreckBuf: DynamicInstanceBuffer;
  private readonly wrecks = new Wrecks(() => performance.now() / 1000);

  private readonly trains: TrainPass;
  private readonly trainUniforms: Uniforms;
  private readonly planes: PlanePass;
  private readonly planeUniforms: Uniforms;
  private readonly contrails: ContrailPass;

  private readonly wakes: WakePass;
  private readonly wakePower = new WakePower();

  /** How far into the current tick what moves is drawn. */
  private readonly clock: TickClock;
  /** Whole hull of a carrier. */
  private readonly carrierHull: number;

  private quadBuf: WebGLBuffer;
  private paletteTex: WebGLTexture;
  private effectTex: WebGLTexture;
  private atlasTex: WebGLTexture;
  /** Where each unit is drawn, and which way. */
  private readonly courses: Courses;

  /** Last game engine tick received for smoothing calculation resets */
  private lastGameTick = -1;
  /** Wall-clock start, for uTime (seconds) — matches StructurePass so the
   *  warship/train effects animate at the same pace as the structures effect. */
  private startTime = performance.now();

  /** unitType string → atlas column */
  private typeToAtlasCol = new Map<string, number>();

  // Trade-friendly detection: enemy trade ships heading to a self/allied port
  private localPlayerID = 0;
  private friendlyOwners = new Set<number>();
  private structures: Map<number, UnitState> = new Map();

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    paletteTex: WebGLTexture,
    effectTex: WebGLTexture,
    settings: RenderSettings,
    private readonly config: Config,
    terrainBytesTex: WebGLTexture,
    runways: Runways = () => [],
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = header.mapWidth;
    this.courses = new Courses(header.mapWidth);
    this.rails = new Rails(header.mapWidth);
    this.flights = new Flights(header.mapWidth, {
      runways,
      courseOf: (id) => this.courses.now(id),
      deck: drawnSize(UT_AIRCRAFT_CARRIER, 1e4).length,
    });
    this.paletteTex = paletteTex;
    this.effectTex = effectTex;
    this.clock = new TickClock(config.msPerTick());
    this.carrierHull = config.unitInfo(UnitType.AircraftCarrier).maxHealth ?? 1;
    this.wakes = new WakePass(gl, terrainBytesTex);

    // Build unitType string → atlas column mapping
    for (let i = 0; i < header.unitTypes.length; i++) {
      const col = UNIT_ORDER.indexOf(header.unitTypes[i]);
      if (col >= 0) {
        this.typeToAtlasCol.set(header.unitTypes[i], col);
      }
    }

    // Compile shaders
    const paints = {
      PALETTE_SIZE: getPaletteSize(),
      TRAIN: 0,
      TINY,
      WARSHIP_COL,
      WARSHIP_EFFECT_ROW_BASE: WARSHIP_EFFECT_BLOCK * MAX_TRAIL_COLORS,
      TRAIN_FIRST_COL,
      TRAIN_EFFECT_ROW_BASE: TRAIN_EFFECT_BLOCK * MAX_TRAIL_COLORS,
      GLOW_CELLS,
      ...FLAGS,
    };
    this.program = createProgram(
      gl,
      shaderSrc(withPictures(unitVertSrc), {
        ATLAS_COLS,
        HEADINGS,
        MEDAL_CELL,
        MEDAL_BELOW_PX,
        MEDAL_PX,
        TINY,
        GLOW_FIRST_COL,
        GLOW_LAST_COL,
        SHIP_COLS: SHIPS.size,
        FULL_LEAN: 0.22,
        ...FLAGS,
      }),
      shaderSrc(unitFragSrc, { ...paints, HEELS: 1 }),
      "UnitPass",
    );
    this.u = this.uniformsOf(this.program);
    gl.uniform4fv(
      this.u.uLook,
      Object.values(UNIT_LOOKS).flatMap((l) => [
        l.size,
        l.least,
        l.lift,
        l.medal,
      ]),
    );

    // Until the atlas is there: one empty pixel
    this.atlasTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(4),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Start async atlas build
    void this.loadAtlas();

    // --- Shared quad buffer ---
    this.quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );

    // The planes wear no ship's nor train's effect: no such column.
    this.planes = new PlanePass(
      gl,
      this.quadBuf,
      shaderSrc(unitFragSrc, {
        ...paints,
        TINY: NEVER,
        WARSHIP_COL: -9,
        TRAIN_FIRST_COL: 999,
      }),
    );
    this.planeUniforms = this.uniformsOf(this.planes.program);
    // All of a train wears its effect, whatever the column.
    this.trains = new TrainPass(
      gl,
      this.quadBuf,
      shaderSrc(unitFragSrc, {
        ...paints,
        TRAIN: 1,
        TINY: NEVER,
        WARSHIP_COL: -9,
        TRAIN_FIRST_COL: 0,
      }),
    );
    this.trainUniforms = this.uniformsOf(this.trains.program);
    this.contrails = new ContrailPass(gl, terrainBytesTex);

    // --- Ground instance buffer + VAO ---
    const groundGlBuf = gl.createBuffer()!;
    this.groundBuf = new DynamicInstanceBuffer(
      gl,
      groundGlBuf,
      1024,
      FLOATS_PER_INSTANCE,
    );
    this.groundVao = createUnitVao(gl, this.quadBuf, groundGlBuf);

    // --- Missile instance buffer + VAO ---
    const missileGlBuf = gl.createBuffer()!;
    this.missileBuf = new DynamicInstanceBuffer(
      gl,
      missileGlBuf,
      512,
      FLOATS_PER_INSTANCE,
    );
    this.missileVao = createUnitVao(gl, this.quadBuf, missileGlBuf);

    // --- Wreck instance buffer + VAO ---
    const wreckGlBuf = gl.createBuffer()!;
    this.wreckBuf = new DynamicInstanceBuffer(
      gl,
      wreckGlBuf,
      32,
      FLOATS_PER_INSTANCE,
    );
    this.wreckVao = createUnitVao(gl, this.quadBuf, wreckGlBuf);
  }

  /** Where the program's uniforms are; says which texture is where. */
  private uniformsOf(program: WebGLProgram): Uniforms {
    const gl = this.gl;
    gl.useProgram(program);
    const samplers = ["uPalette", "uAtlas", "uAffiliation", "uEffect"];
    samplers.forEach((name, i) =>
      gl.uniform1i(gl.getUniformLocation(program, name), i),
    );
    return Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
    ) as Uniforms;
  }

  private async loadAtlas(): Promise<void> {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = unitAtlasUrl;
    await img.decode();
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, gl.RG, gl.UNSIGNED_BYTE, img);
  }

  /** What is only partly there, or was: wakes, trains in a station... */
  private readonly fades = new Fades();

  /** `from`, `there`: how much of it is there as the tick comes, and at its
   *  end. */
  private emit(
    missile: boolean,
    id: number,
    owner: number,
    column: number,
    flags: number,
    c: Course,
    from = 1,
    there = 1,
  ): void {
    const buf = missile ? this.missileBuf : this.groundBuf;
    const i = missile ? this.missileCount++ : this.groundCount++;
    buf.ensureCapacity(i + 1);
    const { float32, uint8 } = buf;
    const f = i * FLOATS_PER_INSTANCE;
    putCourse(float32, f, c);
    float32[f + 12] = owner;
    float32[f + 13] = from;
    float32[f + 14] = there;
    const b = f * 4 + 60;
    uint8[b] = column;
    uint8[b + 1] = flags;
    uint8[b + 2] = id;
    uint8[b + 3] = 0;
  }

  /** Screen pixels per tile; drives the least sizes and the medals. */
  setZoom(zoom: number): void {
    this.zoom = zoom;
  }

  private guests: readonly Guest[] = [];
  /** Boats and planes that are not the game's, for its next tick. */
  setGuests(guests: readonly Guest[]): void {
    this.guests = guests;
  }

  /** The trains that are drawn on their rails, for the current tick. */
  private readonly rails: Rails;
  private trainsNow: { car: Vehicle; course: Course }[] = [];

  /** The planes, for the current tick. */
  private readonly flights: Flights;
  private planesNow: { flying: Flying; course: Course }[] = [];
  /** Those that are not all there, on their way in or out; and a tick ago. */
  private partly = new Map<number, Fade>();
  private wasPartly = new Map<number, Fade>();
  /** Where all that moves is worked out, and whether that has just grown. */
  private readonly scope = new Scope();
  private view: Rect | null = null;
  private wider = false;
  /** What was told last, for what comes into view meanwhile. */
  private told: { units: Map<number, UnitState>; ways: KnownWays } | null =
    null;
  /** What the tick that is drawn took over from the last one. */
  private over: Handover = STILL;
  /** Whether trains and planes are drawn as such during this tick, each on its
   *  rails or its flight. Seen from afar they go from tile to tile like all
   *  that moves, for a fraction of the work. */
  private near = true;

  /** Where trains and planes are to be at the end of a tick that is not shown
   *  yet. */
  private planned: {
    tick: number;
    vehicles: readonly Vehicle[];
    flying: readonly Flying[];
  } | null = null;
  /** From when on the threads of this tick are drawn, until they are left. */
  private threadsFrom: number | null = null;

  /** Where wheels touch the ground during the current tick. */
  get touching(): readonly Touch[] {
    return this.flights.touching;
  }

  /** Works out ahead of updateUnits() where trains and planes are to be at the
   *  end of the tick that comes. Nothing of it shows yet. */
  planTraffic(
    units: ReadonlyMap<number, UnitState>,
    tick: number,
    { trains }: KnownWays = NO_WAYS,
  ): void {
    if (tick === this.lastGameTick || tick === this.planned?.tick) return;
    const { scope } = this;
    if (this.view !== null) scope.around(this.view);
    const near = !this.fromAfar();
    if (!this.fromAfar(SOON)) this.rails.prepare(trains, units, scope);
    this.planned = {
      tick,
      vehicles: near ? this.rails.step(trains, units, tick, scope) : [],
      flying: near ? this.flights.step(units, tick, scope) : [],
    };
  }

  /** What one sees of the map (tiles), before each picture, after setZoom().
   *  True when it takes in more than was worked out, or shows it another way:
   *  that is done now. */
  look(view: Rect): boolean {
    this.view = view;
    const near = !this.fromAfar();
    if (this.scope.covers(view) && near === this.near) return false;
    this.scope.around(view);
    this.near = near;
    this.wider = true;
    // What is planned is completed when its tick begins.
    if (this.told === null || this.planned !== null) return false;
    this.updateUnits(this.told.units, this.lastGameTick, this.told.ways);
    return true;
  }

  updateUnits(
    units: Map<number, UnitState>,
    gameTick: number,
    ways: KnownWays = NO_WAYS,
  ): void {
    this.planTraffic(units, gameTick, ways);
    this.told = { units, ways };
    if (this.planned?.tick === gameTick) {
      this.lastGameTick = gameTick;
      this.over = this.clock.tick(performance.now());
      this.courses.begin(this.over, gameTick);
      this.fades.begin(this.over);
      this.wakePower.turn();
      const { vehicles, flying } = this.planned;
      this.planned = null;
      this.trainsNow = [];
      this.planesNow = [];
      this.wasPartly = this.partly;
      this.partly = new Map();
      this.bring(vehicles, flying);
      this.threadsFrom = this.over.from;
    }
    const near = (this.near = !this.fromAfar());
    if (!near) {
      this.trainsNow = [];
      this.planesNow = [];
      this.partly.clear();
      this.rails.clear();
      this.flights.clear();
    } else if (this.wider) {
      this.bring(
        this.rails.step(ways.trains, units, gameTick, this.scope),
        this.flights.step(units, gameTick, this.scope),
      );
    }
    this.wider = false;
    this.groundCount = 0;
    this.missileCount = 0;
    const wakes: Wake[] = [];
    const zoom = this.zoom / displayDpr();
    const plans = ways.plans;
    // The ships that have a hull in the game first: merchants keep clear of
    // them.
    for (const type of FLEET) {
      for (const unit of unitsOfType(units, type)) {
        const x = unit.pos % this.mapW;
        if (!this.scope.has(x, (unit.pos - x) / this.mapW)) continue;
        if (unit.isActive && unit.waitTicks <= 0 && this.shown(unit)) {
          this.courses.step(unit, gameTick);
        }
      }
    }
    // Trains first: they go under the buildings.
    for (const unit of unitsOfType(units, UT_TRAIN)) {
      this.listUnit(unit, gameTick, plans, zoom, wakes);
    }
    this.trainsTo = this.groundCount;
    for (const unit of moversOf(units)) {
      if (unit.unitType === UT_TRAIN) continue;
      this.listUnit(unit, gameTick, plans, zoom, wakes);
    }
    for (const { unit, there } of this.guests) {
      const course = this.courses.step(unit, gameTick);
      if (SHIPS.has(unit.unitType)) this.wake(unit, course, zoom, wakes);
      const column = this.typeToAtlasCol.get(unit.unitType);
      if (column === undefined) continue;
      const from = this.fades.aim(unit.id, there, there < 1 ? 0 : 1);
      if (from <= 0 && there <= 0) continue;
      this.emit(
        ...([false, unit.id, unit.ownerID, column] as const),
        ...([FLAGS.FLAG_NORMAL, course, from, there] as const),
      );
    }
    this.listTraffic();
    this.courses.turn(units, gameTick);
    this.wakes.set(wakes);
    this.send(this.groundBuf, this.groundCount);
    this.send(this.missileBuf, this.missileCount);
  }

  /** One of what goes from tile to tile. */
  private listUnit(
    unit: UnitState,
    gameTick: number,
    plans: KnownWays["plans"],
    zoom: number,
    wakes: Wake[],
  ): void {
    if (!unit.isActive || unit.waitTicks > 0) return;
    const { unitType } = unit;
    if (unitType === UT_TRAIN && this.rails.drives(unit.id)) return;
    if (PLANE_TYPES.has(unitType) && this.flights.drives(unit.id)) return;

    const x = unit.pos % this.mapW;
    if (!this.scope.has(x, (unit.pos - x) / this.mapW)) return;

    let atlasIdx = this.typeToAtlasCol.get(unitType);

    // Train sub-type resolution: "Train" isn't in UNIT_ORDER.
    // Resolve to engine/carriage/loaded carriage based on trainType + loaded fields.
    if (atlasIdx === undefined && unit.unitType === UT_TRAIN) {
      const tt = unit.trainType;
      if (tt === TrainType.Engine || tt === TrainType.TailEngine) {
        atlasIdx = TRAIN_ENGINE_COL;
      } else {
        atlasIdx = unit.loaded ? TRAIN_CARRIAGE_LOADED_COL : TRAIN_CARRIAGE_COL;
      }
    }

    if (atlasIdx === undefined || !this.shown(unit)) return;

    const course = this.courses.step(unit, gameTick, plans.get(unit.id));
    if (SHIPS.has(unit.unitType)) this.wake(unit, course, zoom, wakes);
    const missile = MISSILE_TYPES.has(unit.unitType);
    const flags = this.flagsOf(unit, gameTick) | this.scarsOf(unit);
    const { id, ownerID } = unit;
    this.emit(missile, id, ownerID, atlasIdx, flags, course);
    // Shells emit a second instance a tick behind (2-pixel trail effect)
    if (unit.unitType === UT_SHELL && unit.lastPos !== unit.pos) {
      const behind = {
        ...course,
        x: course.x - course.vx,
        y: course.y - course.vy,
        lastX: course.lastX - course.lastVx,
        lastY: course.lastY - course.lastVy,
      };
      this.emit(missile, id, ownerID, atlasIdx, flags, behind);
    }
  }

  /** Trains and planes of the tick that begins, or that come into view during
   *  it. */
  private bring(vehicles: readonly Vehicle[], flying: readonly Flying[]): void {
    const { over, courses, lastGameTick: tick } = this;
    for (const car of vehicles) {
      car.shows.aim(car.there, over.part);
      if (car.there < 1 || car.shows.from < 1) {
        this.partly.set(car.id, car.shows);
      }
      this.trainsNow.push({ car, course: courses.place(car.id, car, tick) });
    }
    this.flights.glide(flying, over);
    for (const f of flying) {
      if (f.shows.to < 1 || f.shows.from < 1) this.partly.set(f.id, f.shows);
      this.planesNow.push({ flying: f, course: courses.place(f.id, f, tick) });
    }
  }

  private send(buf: DynamicInstanceBuffer, count: number): void {
    if (count === 0) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.buffer);
    gl.bufferSubData(
      ...[gl.ARRAY_BUFFER, 0, buf.float32, 0, count * FLOATS_PER_INSTANCE],
    );
  }

  /** Lists trains and planes seen from near, which have passes of their own;
   *  from afar they are specks and medals like the rest. */
  private listTraffic(): void {
    this.trains.begin();
    for (const { car, course } of this.trainsNow) this.trains.add(car, course);
    this.trains.end();
    this.planes.begin();
    for (const { flying, course } of this.planesNow) {
      this.planes.add(flying, course);
    }
    this.planes.end();
  }

  /** What planes leave in the sky: once updateUnits() has shown them. */
  leaveThreads(): void {
    const from = this.threadsFrom;
    if (from === null) return;
    this.threadsFrom = null;
    // From afar there are none: those that were left fade unseen.
    if (!this.near && !this.contrails.shows) return;
    this.contrails.tick(this.planesNow, this.lastGameTick + from, from);
  }

  /** Where and which way a unit is drawn, or was just before it was gone. */
  courseOf(unitID: number): Course | undefined {
    return this.courses.of(unitID);
  }

  /** What one sees of it until the next tick: see Road. Nothing of what is
   *  inside a building. */
  roadOf(unitID: number): Road | undefined {
    if (this.showsOf(unitID) === 0) return undefined;
    return this.courses.roadOf(unitID);
  }

  /** How much of it there is during this tick, 0..1; for what is just gone,
   *  during the last one. */
  showsOf(unitID: number): number {
    const now = this.partly.get(unitID);
    const fade =
      now ?? (this.courseNow(unitID) ? undefined : this.wasPartly.get(unitID));
    if (fade === undefined) return 1;
    const { from, to } = fade;
    return (Math.max(0, from) + Math.max(0, to)) / 2;
  }

  /** Seconds a tick lasts. */
  get tickSeconds(): number {
    return this.clock.lasts / 1000;
  }

  /** What tick of the game it is, as evenly as all that moves goes: ticks
   *  don't come evenly. On average half a tick past the last one. */
  gameTime(now = performance.now()): number {
    return this.lastGameTick + 0.5 + this.clock.along(now);
  }

  /** Tiles from the middle of this engine to the end of its train, if it is
   *  near what is in view. */
  tailOf(engine: number): number | undefined {
    return this.rails.tailOf(engine);
  }

  /** The chimney of this engine, if it burns something. */
  smokeOf(engine: number): Smoke | undefined {
    return this.rails.smokeOf(engine);
  }

  /** The same, for those that show now. */
  courseNow(unitID: number): Course | undefined {
    return this.courses.now(unitID);
  }

  /** Where on their courses what moves is drawn now: see placeOf(). */
  glide(now = performance.now()): Glide {
    return this.clock.glide(now);
  }

  /** How much of the current tick has been drawn, 0..1. */
  part(now = performance.now()): number {
    return this.clock.part(now);
  }

  /**
   * Tells what this ship leaves on the water, if anything shows of it.
   * `zoom`: pixels of the page a tile.
   */
  private wake(
    unit: UnitState,
    course: Course,
    zoom: number,
    into: Wake[],
  ): void {
    if (zoom < WAKE_ZOOM) return;
    // It cuts the water with its bow: none while it swings round.
    const { vx, vy, heading } = course;
    const ahead = vx * Math.cos(heading) + vy * Math.sin(heading);
    const [from, to] = this.wakePower.of(unit.id, ahead > ADVANCES);
    if (Math.max(from, to) < 0.05) return;
    // Under water, or behind a medal seen from afar.
    if (unit.unitType === UT_SUBMARINE && !unit.targetable) return;
    const medal = UNIT_LOOKS[unit.unitType as keyof typeof UNIT_LOOKS].medal;
    if (medal > 0 && this.fromAfar()) return;
    const { length, width } = drawnSize(unit.unitType, zoom);
    // Traffic stays discreet, and so does the sea seen from afar.
    const near = (zoom - WAKE_ZOOM) / (WAKE_WHOLE - WAKE_ZOOM);
    const calm = WAKE_FAR + (1 - WAKE_FAR) * Math.min(1, near);
    const share = calm * (medal > 0 ? 1 : 0.5);
    into.push({
      ...{ course, length, width, path: course.helm?.wake() ?? [] },
      ...{ from: from * share, to: to * share },
    });
  }

  /** Where the land is: no ship is drawn sailing over it. */
  setShores(isLand: (x: number, y: number) => boolean): void {
    this.courses.setShores(isLand);
  }

  /** Whether medals stand for what fights, or would once so many times
   *  nearer. */
  private fromAfar(times = 1): boolean {
    const zoom = (this.zoom / displayDpr()) * times;
    return this.settings.unit.unitSize * zoom < MEDAL_BELOW_PX;
  }

  private seeAll = false;
  /** Every submarine shows, whoever it belongs to. */
  setSeeAll(on: boolean): void {
    this.seeAll = on;
  }

  /** What this player may see: not every unit shows all the time. */
  private shown(unit: UnitState): boolean {
    switch (unit.unitType) {
      // Submerged, only its owner and allies see it.
      case UT_SUBMARINE:
        return unit.targetable || this.seeAll || this.isFriendly(unit.ownerID);
      // In its hangar.
      case UT_BOMBER:
        return unit.targetable;
      // A bomber's load, created right on its target: only its blast shows.
      case UT_CRUISE_MISSILE:
        return unit.targetTile !== unit.pos;
      default:
        return true;
    }
  }

  private isFriendly(owner: number): boolean {
    return owner === this.localPlayerID || this.friendlyOwners.has(owner);
  }

  /** The upper bits of the flags: how hurt a ship is. */
  private scarsOf(unit: UnitState): number {
    if (unit.health === null) return 0;
    const wear = wearOf(healthLeft(unit, this.config));
    return wear << 4;
  }

  private flagsOf(unit: UnitState, now: number): number {
    switch (unit.unitType) {
      case UT_TRADE_SHIP:
        return this.tradeFlag(unit);
      case UT_WARSHIP:
        if (unit.retreating) return FLAGS.FLAG_RETREATING;
        // Red is for a fight of mine, or one seen from near.
        return unit.targetUnitId !== null &&
          (unit.ownerID === this.localPlayerID || !this.fromAfar())
          ? FLAGS.FLAG_ANGRY
          : FLAGS.FLAG_NORMAL;
      case UT_AIRCRAFT_CARRIER:
        return outOfService(unit, this.carrierHull, now)
          ? FLAGS.FLAG_OUT_OF_SERVICE
          : FLAGS.FLAG_NORMAL;
      case UT_SUBMARINE:
        return unit.targetable ? FLAGS.FLAG_NORMAL : FLAGS.FLAG_SUBMERGED;
      default:
        if (!MISSILE_TYPES.has(unit.unitType)) return FLAGS.FLAG_NORMAL;
        // Untargetable nukes render dimmed so players can tell SAMs can't
        // hit them
        return unit.targetable
          ? FLAGS.FLAG_FLICKER
          : FLAGS.FLAG_FLICKER_UNTARGETABLE;
    }
  }

  /**
   * Alt-view trade ship color from owner + destination port owner: green when
   * the player is on either end, yellow for an ally or teammate, else the
   * owner's affiliation.
   */
  private tradeFlag(unit: UnitState): number {
    if (unit.targetUnitId === null || this.localPlayerID === 0) {
      return FLAGS.FLAG_NORMAL;
    }
    const port = this.structures.get(unit.targetUnitId);
    if (port === undefined) return FLAGS.FLAG_NORMAL;
    const me = this.localPlayerID;
    if (unit.ownerID === me || port.ownerID === me) {
      return FLAGS.FLAG_TRADE_SELF;
    }
    return this.isFriendly(unit.ownerID) || this.isFriendly(port.ownerID)
      ? FLAGS.FLAG_TRADE_FRIENDLY
      : FLAGS.FLAG_NORMAL;
  }

  setAltView(active: boolean): void {
    this.altView = active;
  }
  setAffiliationTex(tex: WebGLTexture): void {
    this.affiliationTex = tex;
  }
  setLocalPlayer(id: number): void {
    this.localPlayerID = id;
  }
  setAllies(allies: Set<number>): void {
    this.friendlyOwners = allies;
  }
  setStructures(structs: Map<number, UnitState>): void {
    this.structures = structs;
  }

  /** Bind shared program state + uniforms (call before drawGround/drawMissiles). */
  private bindProgram(
    cameraMatrix: Float32Array,
    program = this.program,
    u = this.u,
  ): void {
    const gl = this.gl;
    gl.useProgram(program);

    const us = this.settings.unit;
    const now = performance.now();
    gl.uniformMatrix3fv(u.uCamera, false, cameraMatrix);
    gl.uniform1f(u.uShadow, 0);
    gl.uniform4f(u.uGlide, ...this.glide(now));
    gl.uniform1f(u.uPart, this.part(now));
    gl.uniform1f(u.uTime, (now - this.startTime) / 1000);
    gl.uniform1f(u.uUnitSize, us.unitSize);
    gl.uniform1f(u.uZoom, this.zoom);
    gl.uniform1f(u.uDpr, displayDpr());
    gl.uniform1f(u.uFlickerSpeed, us.flickerSpeed);
    gl.uniform3f(u.uAngryColor, us.angryR, us.angryG, us.angryB);
    gl.uniform1i(u.uAltView, this.altView ? 1 : 0);
    gl.uniform1i(u.uPassing, 1);
    const af = this.settings.affiliation;
    gl.uniform3f(u.uSelfColor, af.selfR, af.selfG, af.selfB);
    gl.uniform3f(u.uAllyColor, af.allyR, af.allyG, af.allyB);
    gl.uniform1f(u.uGlowScale, us.hBombGlowScale);
    gl.uniform3f(u.uGlowColor, us.hBombGlowR, us.hBombGlowG, us.hBombGlowB);
    gl.uniform1f(u.uGlowStrength, us.hBombGlowStrength);
    gl.uniform1f(u.uGlowInner, us.hBombGlowInner);
    gl.uniform1f(u.uUntargetableAlpha, us.untargetableAlpha);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.paletteTex);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);

    if (this.affiliationTex) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.affiliationTex);
    }

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.effectTex);
  }

  /** Its last moments, drawn from now on without the game's help. */
  addWreck(wreck: Wreck): void {
    // Its own side still sees a submarine under water.
    if (wreck.ending === Ending.Dives && this.isFriendly(wreck.owner)) return;
    this.wrecks.add(wreck);
  }

  /** The trains, under the buildings they go through; before drawGround(). */
  drawTrains(cameraMatrix: Float32Array): void {
    if (this.trainsTo > 0) {
      this.bindProgram(cameraMatrix);
      this.drawListed(0, this.trainsTo);
    }
    if (this.trainsNow.length === 0) return;
    this.drawNear(this.trains, this.trainUniforms, cameraMatrix);
  }

  /** Part of what is listed for the ground, each with its shadow. */
  private drawListed(from: number, to: number): void {
    if (from === to) return;
    const { gl, groundBuf } = this;
    gl.bindVertexArray(this.groundVao);
    readFrom(gl, groundBuf.buffer, from);
    this.drawWithShadow(to - from);
  }

  /** Draw what is at sea, and planes seen from afar. `studied`: for the study
   *  view, with no wakes and none of those that only pass. */
  drawGround(cameraMatrix: Float32Array, studied = false): void {
    const wrecks = this.uploadWrecks();
    if (this.groundCount - this.trainsTo + wrecks === 0) return;
    if (!this.altView && !studied) {
      const now = performance.now();
      this.wakes.draw(
        cameraMatrix,
        this.glide(now),
        this.part(now),
        effectPixel(this.zoom / displayDpr()),
        (now - this.startTime) / 1000,
      );
    }
    this.bindProgram(cameraMatrix);
    this.gl.uniform1i(this.u.uPassing, studied ? 0 : 1);
    this.drawListed(this.trainsTo, this.groundCount);
    if (wrecks > 0) {
      this.gl.bindVertexArray(this.wreckVao);
      this.drawWithShadow(wrecks);
    }
  }

  /** Trains or planes, each with a program and an atlas of their own. */
  private drawNear(
    pass: TrainPass | PlanePass,
    u: Uniforms,
    cameraMatrix: Float32Array,
    studied = false,
  ): void {
    pass.draw(
      () => {
        this.bindProgram(cameraMatrix, pass.program, u);
        if (studied) this.gl.uniform1i(u.uPassing, 0);
      },
      this.altView ? null : (on) => this.gl.uniform1f(u.uShadow, on ? 1 : 0),
    );
  }

  /** What flies, over all that is on the ground and at sea; after
   *  drawGround(). `studied`: with no trails, and none that only pass. */
  drawPlanes(cameraMatrix: Float32Array, studied = false): void {
    if (!this.near) return;
    if (this.planesNow.length === 0 && !this.contrails.shows) return;
    if (!this.altView && !studied) {
      const now = this.gameTime() - 0.5;
      this.contrails.draw(cameraMatrix, now, this.zoom / displayDpr());
    }
    this.drawNear(this.planes, this.planeUniforms, cameraMatrix, studied);
  }

  private uploadWrecks(): number {
    if (this.wrecks.size === 0) return 0;
    const views = this.wrecks.views();
    let n = 0;
    this.wreckBuf.ensureCapacity(views.length);
    const { float32, uint8 } = this.wreckBuf;
    for (const v of views) {
      const column = this.typeToAtlasCol.get(v.type);
      if (column === undefined) continue;
      const f = n++ * FLOATS_PER_INSTANCE;
      // The shader adds the half tile the game's whole tiles lack.
      float32.fill(0, f, f + 12);
      float32[f] = float32[f + 4] = v.x - 0.5;
      float32[f + 1] = float32[f + 5] = v.y - 0.5;
      float32[f + 8] = float32[f + 10] = v.heading;
      float32[f + 12] = v.owner;
      const b = f * 4 + 60;
      uint8[b] = column;
      uint8[b + 1] = WRECK_FLAGS[v.ending];
      uint8[b + 2] = v.owner;
      uint8[b + 3] = v.gone;
    }
    if (n === 0) return 0;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.wreckBuf.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, float32, 0, n * FLOATS_PER_INSTANCE);
    return n;
  }

  /** SovNation 3D: the instances' cast shadows first, then the units. */
  private drawWithShadow(count: number): void {
    const gl = this.gl;
    if (!this.altView) {
      gl.uniform1f(this.u.uShadow, 1);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
      gl.uniform1f(this.u.uShadow, 0);
    }
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
  }

  /** Draw missiles/projectiles (nukes, shells, SAM, MIRV warheads). Render above structures. */
  drawMissiles(cameraMatrix: Float32Array, studied = false): void {
    if (this.missileCount === 0) return;
    this.bindProgram(cameraMatrix);
    const gl = this.gl;
    gl.uniform1i(this.u.uPassing, studied ? 0 : 1);
    gl.bindVertexArray(this.missileVao);
    this.drawWithShadow(this.missileCount);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.wakes.dispose();
    this.trains.dispose();
    this.planes.dispose();
    this.contrails.dispose();
    this.groundBuf.dispose();
    this.missileBuf.dispose();
    this.wreckBuf.dispose();
    gl.deleteBuffer(this.quadBuf);
    gl.deleteVertexArray(this.groundVao);
    gl.deleteVertexArray(this.missileVao);
    gl.deleteVertexArray(this.wreckVao);
    gl.deleteTexture(this.atlasTex);
  }
}
