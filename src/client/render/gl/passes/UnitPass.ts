/**
 * UnitPass — the mobile units: ships, planes, trains, missiles, and the
 * medals that stand for the ships and bombers seen from afar.
 *
 * Every unit is a little top-down picture photographed in advance for 32
 * headings and three sizes (scripts/sovnation/unit_atlas.py): the light comes
 * from the same side whichever way it goes, and nothing is rotated here. The
 * atlas holds materials and light; the shader gives them their colours.
 *
 * Two instanced draw calls per frame — ground units and missiles are
 * split into separate buffers for correct layer ordering:
 *   Ground/sea (boats, planes, trains) → rendered below structures
 *   Missiles (nukes, shells, SAM, MIRV warheads) → rendered above structures
 *
 * Data flow:
 *   FrameSnapshot.units → filter by typeToAtlasIdx → instance VBO → GPU,
 *   once a tick; the shader glides each unit from its last tile to the next.
 *   Shells emit 2 instances to match the live game's 2-pixel trail.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { CARRIER_SERVICE_HEALTH } from "@sovnation/engine-lib/game/Balance";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import type { RendererConfig, UnitState } from "../../types";
import {
  TrainType,
  UT_AIRCRAFT_CARRIER,
  UT_SUBMARINE,
  UT_ARMY,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_CRUISE_MISSILE,
  UT_FIGHTER_JET,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
} from "../../types";
import { DynamicInstanceBuffer } from "../DynamicBuffer";
import type { RenderSettings } from "../RenderSettings";
import unitFragSrc from "../shaders/unit/unit.frag.glsl?raw";
import unitVertSrc from "../shaders/unit/unit.vert.glsl?raw";
import {
  getPaletteSize,
  MAX_TRAIL_COLORS,
  TRAIN_EFFECT_BLOCK,
  WARSHIP_EFFECT_BLOCK,
} from "../utils/ColorUtils";
import { displayDpr } from "../utils/Dpr";
import { createProgram, shaderSrc } from "../utils/GlUtils";

const unitAtlasUrl = assetUrl("atlases/unit-atlas.png");

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * One entry per atlas column, in the order of unit_models.py's MODELS:
 * its size (times settings.unit.unitSize tiles), the least it may measure on
 * screen (CSS pixels), its height above the ground in its own lengths (how far
 * its shadow falls) and the size of its medal (0: none).
 *
 * Civilian traffic and troop boats stay small and discreet at every zoom;
 * warships and carriers are the ones that stand out from afar, the carrier
 * always plainly the largest.
 */
interface Look {
  size: number;
  least: number;
  lift: number;
  medal: number;
}

const look = (size: number, least: number, lift: number, medal = 0): Look => ({
  size,
  least,
  lift,
  medal,
});

/** TrainEngine/TrainCarriage/TrainCarriageLoaded are synthetic names: Train
 *  is resolved in updateUnits() via trainType + loaded fields. */
export const UNIT_LOOKS = {
  [UT_TRANSPORT]: look(0.6, 8, 0.1),
  [UT_TRADE_SHIP]: look(0.52, 7, 0.1),
  [UT_WARSHIP]: look(1.15, 18, 0.1, 1),
  [UT_AIRCRAFT_CARRIER]: look(1.9, 30, 0.08, 1.45),
  [UT_SUBMARINE]: look(0.95, 16, 0.05, 1),
  [UT_CARGO_PLANE]: look(0.45, 7, 0.9),
  [UT_FIGHTER_JET]: look(0.48, 9, 0.9),
  [UT_BOMBER]: look(0.95, 16, 0.8, 1),
  [UT_TRANSPORT_PLANE]: look(0.95, 16, 0.8, 1),
  [UT_ATOM_BOMB]: look(0.75, 13, 1.3),
  [UT_HYDROGEN_BOMB]: look(1.1, 18, 1.1),
  [UT_MIRV]: look(1.3, 22, 1),
  [UT_CRUISE_MISSILE]: look(0.55, 10, 0.5),
  [UT_SAM_MISSILE]: look(0.5, 7, 1.2),
  [UT_SHELL]: look(0.5, 4, 0.5),
  [UT_MIRV_WARHEAD]: look(0.36, 6, 1.5),
  [UT_ARMY]: look(1, 16, 0.08),
  TrainEngine: look(0.8, 7, 0.06),
  TrainCarriage: look(0.8, 7, 0.06),
  TrainCarriageLoaded: look(0.8, 7, 0.06),
} as const satisfies Record<string, Look>;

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

const TAU = Math.PI * 2;

/** Eases a unit's heading toward its last step. Without a previous heading
 *  it takes the step's direction at once (0 = east when it has not moved). */
export function smoothHeading(
  prev: number | undefined,
  lastPos: number,
  pos: number,
  mapW: number,
): number {
  if (lastPos === pos) return prev ?? 0;
  const lx = lastPos % mapW;
  const dx = (pos % mapW) - lx;
  const dy = (pos - (pos % mapW)) / mapW - (lastPos - lx) / mapW;
  const target = Math.atan2(dy, dx);
  if (prev === undefined) return target;
  let diff = target - prev;
  diff -= Math.round(diff / TAU) * TAU;
  return prev + diff * 0.45;
}

/** A heading as one byte: 0..255 maps to one full turn. */
export function headingByte(heading: number): number {
  const turns = heading / TAU;
  return Math.round((turns - Math.floor(turns)) * 256) & 255;
}

/** Where a unit of ordinary size would measure less than this many CSS
 *  pixels, medals take over; they never get smaller than the second. */
const MEDAL_BELOW_PX = 26;
const MEDAL_LEAST_PX = 20;

/** First atlas column of the train sprites (engine, carriage, loaded
 *  carriage are contiguous) — gates the train cosmetic effect. */
const TRAIN_FIRST_COL = UNIT_ORDER.indexOf("TrainEngine");

// ---------------------------------------------------------------------------
// Instance data layout
// ---------------------------------------------------------------------------

/**
 * Per-instance data (24 bytes):
 *   float x, y, ownerID    — 12 bytes
 *   uint8 atlas column, flags, heading (headingByte), padding — 4 bytes
 *   float lastX, lastY     —  8 bytes, where it was a tick ago
 */
const FLOATS_PER_INSTANCE = 6;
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
} as const;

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

/** Missile/projectile types — rendered on top of structures in the layer order.
 *  Ground/sea units (boats, trains) render below structures. */
const MISSILE_TYPES: ReadonlySet<string> = new Set([
  UT_CRUISE_MISSILE,
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_MIRV_WARHEAD,
]);

const UNIFORMS = [
  "uCamera",
  "uShadow",
  "uAlong",
  "uTick",
  "uTime",
  "uUnitSize",
  "uZoom",
  "uDpr",
  "uLook",
  "uFlickerSpeed",
  "uAngryColor",
  "uAltView",
  "uSelfColor",
  "uAllyColor",
  "uGlowScale",
  "uGlowColor",
  "uGlowStrength",
  "uGlowInner",
  "uUntargetableAlpha",
] as const;

/** A unit that is further than this from its last tile didn't travel. */
const LEAP = 60;

/** How far into the current tick we are, 0 to 1. */
export function tickProgress(
  now: number,
  tickStart: number,
  tickMs: number,
): number {
  return Math.min(1, Math.max(0, (now - tickStart) / tickMs));
}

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

  // Attribute 1: per-instance vec3 (x, y, ownerID)
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuf);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
  gl.vertexAttribDivisor(1, 1);

  // Attribute 2: per-instance (column, flags, heading) — uint8s, as floats
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, false, BYTES_PER_INSTANCE, 12);
  gl.vertexAttribDivisor(2, 1);

  // Attribute 3: per-instance vec2 (lastX, lastY)
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 2, gl.FLOAT, false, BYTES_PER_INSTANCE, 16);
  gl.vertexAttribDivisor(3, 1);

  gl.bindVertexArray(null);
  return vao;
}

// ---------------------------------------------------------------------------
// UnitPass
// ---------------------------------------------------------------------------

export class UnitPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private program: WebGLProgram;

  private readonly u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation>;
  private zoom = 1;

  private affiliationTex: WebGLTexture | null = null;
  private altView = false;

  // Ground/sea units (boats, trains) — render below structures
  private groundVao: WebGLVertexArrayObject;
  private groundBuf: DynamicInstanceBuffer;
  private groundCount = 0;

  // Missiles/projectiles (nukes, shells, SAM) — render above structures
  private missileVao: WebGLVertexArrayObject;
  private missileBuf: DynamicInstanceBuffer;
  private missileCount = 0;

  private lastUnitsUpdateMs = 0;
  /** What a tick lasts, in ms: Config.msPerTick, then as measured. */
  private tickIntervalMs: number;
  /** Whole hull of a carrier. */
  private readonly carrierHull: number;

  private quadBuf: WebGLBuffer;
  private paletteTex: WebGLTexture;
  private effectTex: WebGLTexture;
  private atlasTex: WebGLTexture;
  /** Unit id → smoothed heading (radians, y down), kept while it is stopped
   *  so it does not snap back. */
  private headings = new Map<number, number>();

  /** Render frame counter received from renderer — drives the blinking */
  private frameTick = 0;
  /** Last game engine tick received for smoothing calculation resets */
  private lastGameTick = -1;
  /** Wall-clock start, for uTime (seconds) — matches StructurePass so the
   *  warship/train effects animate at the same pace as the structures effect. */
  private startTime = performance.now();

  /** unitType string → atlas column */
  private typeToAtlasCol = new Map<string, number>();
  private mapW: number;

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
    config: Config,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.mapW = header.mapWidth;
    this.paletteTex = paletteTex;
    this.effectTex = effectTex;
    this.tickIntervalMs = config.msPerTick();
    this.carrierHull = config.unitInfo(UnitType.AircraftCarrier).maxHealth ?? 1;

    // Build unitType string → atlas column mapping
    for (let i = 0; i < header.unitTypes.length; i++) {
      const col = UNIT_ORDER.indexOf(header.unitTypes[i]);
      if (col >= 0) {
        this.typeToAtlasCol.set(header.unitTypes[i], col);
      }
    }

    // Compile shaders
    this.program = createProgram(
      gl,
      shaderSrc(unitVertSrc, {
        ATLAS_COLS,
        HEADINGS,
        MEDAL_CELL,
        MEDAL_BELOW_PX,
        MEDAL_LEAST_PX,
        GLOW_FIRST_COL,
        GLOW_LAST_COL,
        ...FLAGS,
      }),
      shaderSrc(unitFragSrc, {
        PALETTE_SIZE: getPaletteSize(),
        WARSHIP_COL,
        WARSHIP_EFFECT_ROW_BASE: WARSHIP_EFFECT_BLOCK * MAX_TRAIL_COLORS,
        TRAIN_FIRST_COL,
        TRAIN_EFFECT_ROW_BASE: TRAIN_EFFECT_BLOCK * MAX_TRAIL_COLORS,
        GLOW_CELLS,
        ...FLAGS,
      }),
      "UnitPass",
    );
    this.u = Object.fromEntries(
      UNIFORMS.map((name) => [
        name,
        gl.getUniformLocation(this.program, name)!,
      ]),
    ) as typeof this.u;

    // Texture unit bindings
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "uPalette"), 0);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAtlas"), 1);
    gl.uniform1i(gl.getUniformLocation(this.program, "uAffiliation"), 2);
    gl.uniform1i(gl.getUniformLocation(this.program, "uEffect"), 3);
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

  private emit(
    missile: boolean,
    u: UnitState,
    column: number,
    flags: number,
    heading: number,
  ): void {
    const buf = missile ? this.missileBuf : this.groundBuf;
    const i = missile ? this.missileCount++ : this.groundCount++;
    buf.ensureCapacity(i + 1);
    const { float32, uint8 } = buf;
    const x = u.pos % this.mapW;
    const y = (u.pos - x) / this.mapW;
    let lx = u.lastPos % this.mapW;
    let ly = (u.lastPos - lx) / this.mapW;
    if (Math.abs(lx - x) + Math.abs(ly - y) > LEAP) {
      lx = x;
      ly = y;
    }
    const f = i * FLOATS_PER_INSTANCE;
    float32[f] = x;
    float32[f + 1] = y;
    float32[f + 2] = u.ownerID;
    const b = f * 4 + 12;
    uint8[b] = column;
    uint8[b + 1] = flags;
    uint8[b + 2] = heading;
    float32[f + 4] = lx;
    float32[f + 5] = ly;
  }

  /** Screen pixels per tile; drives the least sizes and the medals. */
  setZoom(zoom: number): void {
    this.zoom = zoom;
  }

  setFrameTick(frameTick: number): void {
    this.frameTick = frameTick;
  }

  updateUnits(units: Map<number, UnitState>, gameTick: number): void {
    if (gameTick !== this.lastGameTick) {
      this.lastGameTick = gameTick;
      const now = performance.now();
      // Follow the pace the game really has (its speed, a slow PC).
      const ms = Math.min(400, Math.max(20, now - this.lastUnitsUpdateMs));
      if (this.lastUnitsUpdateMs > 0) {
        this.tickIntervalMs += (ms - this.tickIntervalMs) * 0.2;
      }
      this.lastUnitsUpdateMs = now;
    }
    this.groundCount = 0;
    this.missileCount = 0;
    const headings = new Map<number, number>();

    for (const unit of units.values()) {
      if (!unit.isActive || unit.waitTicks > 0) continue;
      if (!this.shown(unit)) continue;

      let atlasIdx = this.typeToAtlasCol.get(unit.unitType);

      // Train sub-type resolution: "Train" isn't in UNIT_ORDER.
      // Resolve to engine/carriage/loaded carriage based on trainType + loaded fields.
      if (atlasIdx === undefined && unit.unitType === UT_TRAIN) {
        const tt = unit.trainType;
        if (tt === TrainType.Engine || tt === TrainType.TailEngine) {
          atlasIdx = TRAIN_ENGINE_COL;
        } else {
          atlasIdx = unit.loaded
            ? TRAIN_CARRIAGE_LOADED_COL
            : TRAIN_CARRIAGE_COL;
        }
      }

      if (atlasIdx === undefined) continue;

      // Eased, so that tile-by-tile steps turn into smooth turns.
      const heading = smoothHeading(
        this.headings.get(unit.id),
        unit.lastPos,
        unit.pos,
        this.mapW,
      );
      headings.set(unit.id, heading);
      const missile = MISSILE_TYPES.has(unit.unitType);
      const flags = this.flagsOf(unit, gameTick);
      const turn = headingByte(heading);
      this.emit(missile, unit, atlasIdx, flags, turn);
      // Shells emit a second instance at lastPos (2-pixel trail effect)
      if (unit.unitType === UT_SHELL && unit.lastPos !== unit.pos) {
        const back = { ...unit, pos: unit.lastPos };
        this.emit(missile, back, atlasIdx, flags, turn);
      }
    }
    this.headings = headings;

    const gl = this.gl;
    if (this.groundCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.groundBuf.buffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.groundBuf.float32,
        0,
        this.groundCount * FLOATS_PER_INSTANCE,
      );
    }
    if (this.missileCount > 0) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.missileBuf.buffer);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.missileBuf.float32,
        0,
        this.missileCount * FLOATS_PER_INSTANCE,
      );
    }
  }

  /** What this player may see: not every unit shows all the time. */
  private shown(unit: UnitState): boolean {
    switch (unit.unitType) {
      // Submerged, only its owner and allies see it.
      case UT_SUBMARINE:
        return unit.targetable || this.isFriendly(unit.ownerID);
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

  private flagsOf(unit: UnitState, now: number): number {
    switch (unit.unitType) {
      case UT_TRADE_SHIP:
        return this.tradeFlag(unit);
      case UT_WARSHIP:
        if (unit.retreating) return FLAGS.FLAG_RETREATING;
        return unit.targetUnitId !== null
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
  private bindProgram(cameraMatrix: Float32Array): void {
    const gl = this.gl;
    gl.useProgram(this.program);

    const us = this.settings.unit;
    const u = this.u;
    const now = performance.now();
    gl.uniformMatrix3fv(u.uCamera, false, cameraMatrix);
    gl.uniform1f(u.uShadow, 0);
    gl.uniform1f(
      u.uAlong,
      tickProgress(now, this.lastUnitsUpdateMs, this.tickIntervalMs),
    );
    gl.uniform1f(u.uTick, this.frameTick);
    gl.uniform1f(u.uTime, (now - this.startTime) / 1000);
    gl.uniform1f(u.uUnitSize, us.unitSize);
    gl.uniform1f(u.uZoom, this.zoom);
    gl.uniform1f(u.uDpr, displayDpr());
    gl.uniform1f(u.uFlickerSpeed, us.flickerSpeed);
    gl.uniform3f(u.uAngryColor, us.angryR, us.angryG, us.angryB);
    gl.uniform1i(u.uAltView, this.altView ? 1 : 0);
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

  /** Draw ground/sea units (boats, trains). Render below structures. */
  drawGround(cameraMatrix: Float32Array): void {
    if (this.groundCount === 0) return;
    this.bindProgram(cameraMatrix);
    const gl = this.gl;
    gl.bindVertexArray(this.groundVao);
    this.drawWithShadow(this.groundCount);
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
  drawMissiles(cameraMatrix: Float32Array): void {
    if (this.missileCount === 0) return;
    this.bindProgram(cameraMatrix);
    const gl = this.gl;
    gl.bindVertexArray(this.missileVao);
    this.drawWithShadow(this.missileCount);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.program);
    this.groundBuf.dispose();
    this.missileBuf.dispose();
    gl.deleteBuffer(this.quadBuf);
    gl.deleteVertexArray(this.groundVao);
    gl.deleteVertexArray(this.missileVao);
    gl.deleteTexture(this.atlasTex);
  }
}
