/**
 * PointLightPass — instanced radial-falloff quads for unit/structure lights.
 *
 * Single VBO/VAO: units and structures packed together, uploaded once per tick
 * that the night draws. The rest of draw() is pure GPU: uniforms + one
 * drawArraysInstanced call; the shader glides the lights of what moves.
 */

import type { RendererConfig, UnitState } from "../../types";
import {
  STRUCTURE_TYPES,
  UT_AIRCRAFT_CARRIER,
  UT_AIRPORT,
  UT_ATOM_BOMB,
  UT_CARGO_PLANE,
  UT_COASTAL_BATTERY,
  UT_FARM,
  UT_FISHERY,
  UT_GAS_FIELD,
  UT_GOLD_MINE,
  UT_GRAIN_FIELDS,
  UT_LUMBER_CAMP,
  UT_OIL_WELL,
  UT_PLANTATION,
  UT_RARE_EARTH_MINE,
  UT_URANIUM_MINE,
  UT_CITY,
  UT_DEFENSE_POST,
  UT_FACTORY,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
  UT_MISSILE_SILO,
  UT_PORT,
  UT_SAM_LAUNCHER,
  UT_TRADE_SHIP,
  UT_TRAIN,
  UT_TRANSPORT,
  UT_WARSHIP,
} from "../../types";
import { STAGE_LEVELS, stageOf } from "../places/Stages";
import type { RenderSettings } from "../RenderSettings";
import type { Course } from "../units/Courses";
import { createProgram, shaderSrc } from "../utils/GlUtils";

import lightFragSrc from "../shaders/day-night/light.frag.glsl?raw";
import lightVertSrc from "../shaders/day-night/light.vert.glsl?raw";

// ---------------------------------------------------------------------------
// Light source configuration
// ---------------------------------------------------------------------------

interface LightConfig {
  r: number;
  g: number;
  b: number;
  radius: number;
  intensity: number;
}

const LIGHT_CONFIGS: Record<string, LightConfig> = {
  [UT_CITY]: { r: 1.0, g: 0.7, b: 0.32, radius: 13, intensity: 1.9 },
  [UT_PORT]: { r: 1.0, g: 0.74, b: 0.4, radius: 11, intensity: 1.5 },
  // The lamps of a station, along its platforms.
  [UT_FACTORY]: { r: 1.0, g: 0.83, b: 0.52, radius: 11, intensity: 1.6 },
  [UT_DEFENSE_POST]: { r: 0.85, g: 0.86, b: 0.9, radius: 7, intensity: 0.8 },
  [UT_SAM_LAUNCHER]: { r: 0.75, g: 0.85, b: 1.0, radius: 7, intensity: 0.9 },
  [UT_MISSILE_SILO]: { r: 1.0, g: 0.42, b: 0.24, radius: 8, intensity: 1.1 },
  [UT_TRANSPORT]: { r: 0.9, g: 0.8, b: 0.6, radius: 6, intensity: 2.7 },
  [UT_TRADE_SHIP]: { r: 0.9, g: 0.8, b: 0.6, radius: 6, intensity: 2.7 },
  [UT_WARSHIP]: { r: 0.9, g: 0.85, b: 0.7, radius: 10, intensity: 2.8 },
  [UT_ATOM_BOMB]: { r: 1.0, g: 0.9, b: 0.7, radius: 16, intensity: 1.1 },
  [UT_HYDROGEN_BOMB]: { r: 1.0, g: 0.95, b: 0.6, radius: 22, intensity: 1.3 },
  [UT_MIRV]: { r: 1.0, g: 0.9, b: 0.7, radius: 18, intensity: 1.2 },
  [UT_MIRV_WARHEAD]: { r: 1.0, g: 0.6, b: 0.3, radius: 12, intensity: 1.0 },
  // A train is many UT_TRAIN units (engine + tail + carriages) in a line, and
  // lights blend additively — keep per-unit intensity low (~a trade ship's
  // brightness ÷ car count) so the train corridor doesn't blow out.
  [UT_TRAIN]: { r: 1.0, g: 0.85, b: 0.5, radius: 6, intensity: 0.5 },
  // SovNation structures: built land glows at night. Farms and fields are
  // dim farmhouse lamps; airports a cool runway white; extraction sites a
  // warm work light, oil and gas a flare. Submarines stay dark (stealth).
  [UT_FARM]: { r: 1.0, g: 0.78, b: 0.4, radius: 7, intensity: 0.8 },
  [UT_AIRPORT]: { r: 0.85, g: 0.92, b: 1.0, radius: 14, intensity: 1.4 },
  [UT_COASTAL_BATTERY]: { r: 1.0, g: 0.78, b: 0.45, radius: 7, intensity: 0.9 },
  [UT_AIRCRAFT_CARRIER]: { r: 0.9, g: 0.9, b: 1.0, radius: 12, intensity: 2.6 },
  [UT_CARGO_PLANE]: { r: 1.0, g: 0.95, b: 0.85, radius: 5, intensity: 1.6 },
  [UT_OIL_WELL]: { r: 1.0, g: 0.55, b: 0.2, radius: 12, intensity: 1.3 },
  [UT_GAS_FIELD]: { r: 1.0, g: 0.6, b: 0.25, radius: 12, intensity: 1.3 },
  [UT_GOLD_MINE]: { r: 1.0, g: 0.8, b: 0.45, radius: 10, intensity: 0.8 },
  [UT_URANIUM_MINE]: { r: 0.7, g: 1.0, b: 0.6, radius: 10, intensity: 0.8 },
  [UT_RARE_EARTH_MINE]: { r: 0.85, g: 0.8, b: 1.0, radius: 10, intensity: 0.8 },
  [UT_LUMBER_CAMP]: { r: 1.0, g: 0.7, b: 0.4, radius: 8, intensity: 0.6 },
  [UT_GRAIN_FIELDS]: { r: 1.0, g: 0.82, b: 0.5, radius: 8, intensity: 0.5 },
  [UT_PLANTATION]: { r: 1.0, g: 0.82, b: 0.5, radius: 8, intensity: 0.5 },
  [UT_FISHERY]: { r: 0.95, g: 0.88, b: 0.7, radius: 9, intensity: 0.7 },
};

/** Lamps are lamps; only a hint of the country's colour is left in them. */
const COUNTRY_SHARE = 0.25;
/** How much further a building shines at each of its stages (Stages.ts), and
 *  for each level more; never twice as far. */
const STAGE_REACH = [0, 0.32, 0.7] as const;
const LEVEL_REACH = 0.03;
const MOST_REACH = 0.9;

function reachOf(level: number): number {
  const stage = stageOf(level) - 1;
  const more = Math.max(1, level) - STAGE_LEVELS[stage];
  return Math.min(MOST_REACH, STAGE_REACH[stage] + more * LEVEL_REACH);
}

/** x, y, type; r, g, b; x, y as the tick comes: light has no edges,
 *  so it goes straight from there. */
const FLOATS_PER_LIGHT = 8;
const BYTES_PER_LIGHT = FLOATS_PER_LIGHT * 4;
const MAX_LIGHT_TYPES = 64;
const MAX_LIGHTS = 12288; // units + structures combined
/** Explosions' light, for a moment: the last slots of the type tables. */
const FLASHES = 16;
const FIRST_FLASH = MAX_LIGHT_TYPES - FLASHES;
const FLASH_COLOR = [1, 0.72, 0.42] as const;

interface Flash {
  x: number;
  y: number;
  radius: number;
  /** performance.now() */
  born: number;
  lifeMs: number;
}

/** Where what moves is drawn, for its light to go with it (UnitPass). */
export interface Moving {
  courseNow(unitID: number): Course | undefined;
  /** How much of it there is, 0..1: none inside a building. */
  showsOf(unitID: number): number;
  /** How much of the current tick has been drawn, 0..1. */
  part(): number;
}

/** Whether a country's light is out at (x, y); `town`: it is a town's. */
export type Darkness = (
  country: number,
  x: number,
  y: number,
  town?: boolean,
) => boolean;

export class PointLightPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;

  // Program + uniforms
  private lightProg: WebGLProgram;
  private uLightCam: WebGLUniformLocation;
  private uPart: WebGLUniformLocation;
  private uRadiusMultiplier: WebGLUniformLocation;
  private uRadiusArr: WebGLUniformLocation;
  private uIntensityArr: WebGLUniformLocation;
  private uFalloffPower: WebGLUniformLocation;

  // Single instance buffer — units + structures packed together
  private lightVao: WebGLVertexArrayObject;
  private lightBuf: WebGLBuffer;
  private lightData: Float32Array;
  private lightCount = 0;
  private units: ReadonlyMap<number, UnitState> = new Map();
  private tick = 0;
  /** The buffer isn't that of the last tick yet. */
  private stale = false;
  private flashes: Flash[] = [];

  // Type config
  private typeToIdx = new Map<string, number>();
  private typeConfigs: (LightConfig | undefined)[];
  private typeNames: string[];
  private radiusArr = new Float32Array(MAX_LIGHT_TYPES);
  private intensityArr = new Float32Array(MAX_LIGHT_TYPES);
  private paletteData: Float32Array;

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    paletteData: Float32Array,
    settings: RenderSettings,
    private readonly moving: Moving,
    /** Which countries are without power, null when none is. */
    private readonly darkness: () => Darkness | null = () => null,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.paletteData = paletteData;
    this.mapW = header.mapWidth;

    // Build type → light config mapping
    this.typeNames = header.unitTypes;
    this.typeConfigs = new Array(header.unitTypes.length);
    for (let i = 0; i < header.unitTypes.length; i++) {
      this.typeConfigs[i] = LIGHT_CONFIGS[header.unitTypes[i]];
      this.typeToIdx.set(header.unitTypes[i], i);
    }

    // Light program
    this.lightProg = createProgram(
      gl,
      shaderSrc(lightVertSrc, { MAX_LIGHT_TYPES }),
      lightFragSrc,
      "PointLightPass",
    );
    this.uLightCam = gl.getUniformLocation(this.lightProg, "uCamera")!;
    this.uPart = gl.getUniformLocation(this.lightProg, "uPart")!;
    this.uRadiusMultiplier = gl.getUniformLocation(
      this.lightProg,
      "uRadiusMultiplier",
    )!;
    this.uRadiusArr = gl.getUniformLocation(this.lightProg, "uRadius")!;
    this.uIntensityArr = gl.getUniformLocation(this.lightProg, "uIntensity")!;
    this.uFalloffPower = gl.getUniformLocation(
      this.lightProg,
      "uFalloffPower",
    )!;

    // Instance buffer + VAO
    this.lightData = new Float32Array(MAX_LIGHTS * FLOATS_PER_LIGHT);
    this.lightBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.lightData.byteLength, gl.DYNAMIC_DRAW);

    this.lightVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.lightVao);

    // Attribute 0: quad corner [0,1]
    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Attribute 1: per-instance vec3 (x, y, typeIdx)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, BYTES_PER_LIGHT, 0);
    gl.vertexAttribDivisor(1, 1);

    // Attribute 2: per-instance vec3 (r, g, b)
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, BYTES_PER_LIGHT, 12);
    gl.vertexAttribDivisor(2, 1);

    // Attribute 3: per-instance vec2 (x, y a tick ago)
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 2, gl.FLOAT, false, BYTES_PER_LIGHT, 24);
    gl.vertexAttribDivisor(3, 1);

    gl.bindVertexArray(null);
  }

  /** How bright a country's buildings are by night (Fortunes.ts). */
  brightness?: (x: number, y: number, owner: number) => number;

  /** The units of the tick that begins. */
  updateLights(units: ReadonlyMap<number, UnitState>, tick: number): void {
    this.units = units;
    this.tick = tick;
    this.stale = true;
  }

  /** Pack all light-emitting entities into the instance buffer and upload. */
  private pack(): void {
    const { units, tick } = this;
    this.stale = false;
    let count = 0;
    const dark = this.darkness();

    for (const unit of units.values()) {
      if (!unit.isActive || unit.waitTicks > 0) continue;
      const typeIdx = this.typeToIdx.get(unit.unitType);
      if (typeIdx === undefined) continue;
      // Switched off by an EMP missile: in the dark until it is over.
      if ((unit.disabledEnd ?? 0) > tick) continue;
      const cfg = this.typeConfigs[typeIdx];
      if (!cfg) continue;
      if (count >= MAX_LIGHTS) break;

      const x = unit.pos % this.mapW;
      const y = (unit.pos - x) / this.mapW;
      const stands = STRUCTURE_TYPES.has(unit.unitType);
      // No power: neither lamps nor trains. Ships and planes have their own.
      if (dark !== null && (stands || unit.unitType === UT_TRAIN)) {
        const town = unit.unitType === UT_CITY;
        if (dark(unit.ownerID, x, y, town)) continue;
      }
      const course = stands ? undefined : this.moving.courseNow(unit.id);
      const lit =
        course === undefined
          ? (this.brightness?.(x, y, unit.ownerID) ?? 1)
          : this.moving.showsOf(unit.id);
      if (course !== undefined && lit <= 0) continue;
      const off = count * FLOATS_PER_LIGHT;
      const pOff = unit.ownerID * 4;
      this.lightData[off + 0] = course?.x ?? x;
      this.lightData[off + 1] = course?.y ?? y;
      this.lightData[off + 6] = course?.lastX ?? x;
      this.lightData[off + 7] = course?.lastY ?? y;
      // The part after the point: how much further a larger place shines.
      this.lightData[off + 2] = typeIdx + reachOf(unit.level);
      const own = this.paletteData;
      const tint = (lamp: number, country: number) =>
        (lamp + (country - lamp) * COUNTRY_SHARE) * lit;
      this.lightData[off + 3] = tint(cfg.r, own[pOff]);
      this.lightData[off + 4] = tint(cfg.g, own[pOff + 1]);
      this.lightData[off + 5] = tint(cfg.b, own[pOff + 2]);
      count++;
    }

    this.lightCount = count;
    if (count > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.lightData,
        0,
        count * FLOATS_PER_LIGHT,
      );
    }
  }

  /** An explosion lights the night around it, then dies down. */
  flash(
    x: number,
    y: number,
    radius: number,
    seconds: number,
    delay = 0,
  ): void {
    const now = performance.now();
    this.flashes = this.flashes.filter((f) => now - f.born < f.lifeMs);
    if (this.flashes.length >= FLASHES) {
      // Full: the smallest makes room, unless this one is smaller still.
      let least = 0;
      for (let i = 1; i < FLASHES; i++) {
        if (this.flashes[i].radius < this.flashes[least].radius) least = i;
      }
      if (this.flashes[least].radius > radius) return;
      this.flashes.splice(least, 1);
    }
    this.flashes.push({
      x,
      y,
      radius,
      born: now + delay * 1000,
      lifeMs: seconds * 1000,
    });
  }

  /** Puts the flashes alive after the others; returns how many. */
  private packFlashes(): number {
    if (this.flashes.length === 0) return 0;
    const now = performance.now();
    const first = this.lightCount;
    let n = 0;
    for (const f of this.flashes) {
      const t = (now - f.born) / f.lifeMs;
      if (t < 0 || t >= 1 || first + n >= MAX_LIGHTS) continue;
      const o = (first + n) * FLOATS_PER_LIGHT;
      const type = FIRST_FLASH + n;
      this.lightData.set([f.x, f.y, type, ...FLASH_COLOR, f.x, f.y], o);
      this.radiusArr[type] = f.radius * (0.7 + 0.3 * Math.min(1, t * 6));
      this.intensityArr[type] = 2.6 * (1 - t) * (1 - t);
      n++;
    }
    if (n === 0) {
      this.flashes.length = 0;
      return 0;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuf);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      first * BYTES_PER_LIGHT,
      this.lightData,
      first * FLOATS_PER_LIGHT,
      n * FLOATS_PER_LIGHT,
    );
    return n;
  }

  /**
   * Render instanced point lights into the currently bound FBO.
   * Caller must set up additive blending and viewport.
   */
  draw(cameraMatrix: Float32Array): void {
    // Not once a tick: in full daylight nobody draws them.
    if (this.stale) this.pack();
    const flashes = this.packFlashes();
    if (this.lightCount + flashes === 0) return;

    const gl = this.gl;
    const dn = this.settings.lighting;

    gl.useProgram(this.lightProg);
    gl.uniformMatrix3fv(this.uLightCam, false, cameraMatrix);
    gl.uniform1f(this.uPart, this.moving.part());
    gl.uniform1f(this.uRadiusMultiplier, dn.lightRadiusMultiplier);
    gl.uniform1f(this.uFalloffPower, dn.falloffPower);

    for (let i = 0; i < this.typeNames.length; i++) {
      const cfg = this.typeConfigs[i];
      if (!cfg) continue;
      const ov = this.settings.lightConfigs[this.typeNames[i]];
      this.radiusArr[i] = ov?.radius ?? cfg.radius;
      this.intensityArr[i] = ov?.intensity ?? cfg.intensity;
    }
    gl.uniform1fv(this.uRadiusArr, this.radiusArr);
    gl.uniform1fv(this.uIntensityArr, this.intensityArr);

    gl.bindVertexArray(this.lightVao);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.lightCount + flashes);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteProgram(this.lightProg);
    gl.deleteVertexArray(this.lightVao);
    gl.deleteBuffer(this.lightBuf);
  }
}
