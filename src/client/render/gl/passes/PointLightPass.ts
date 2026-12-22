/**
 * PointLightPass — instanced radial-falloff quads for unit/structure lights.
 *
 * Single VBO/VAO: units and structures packed together, uploaded once per tick.
 * draw() is pure GPU: uniforms + one drawArraysInstanced call.
 */

import type { Config } from "@sovnation/engine-lib/configuration/Config";
import type { RendererConfig, UnitState } from "../../types";
import {
  SMOOTHED_NUKE_TYPES,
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
import type { RenderSettings } from "../RenderSettings";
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
  [UT_FACTORY]: { r: 1.0, g: 0.5, b: 0.2, radius: 11, intensity: 1.6 },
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
/** How much further each level makes a building shine. */
const LEVEL_REACH = 0.09;

const FLOATS_PER_LIGHT = 6;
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

/** Values per smoothing segment in the flat `smoothSegs` array:
 *  (lightIdx, lastX, lastY, x, y). Mirrors UnitPass's nuke smoothing so the
 *  light tracks the smoothly-lerped sprite instead of jumping once per tick. */
const SMOOTH_SEG_STRIDE = 5;

export class PointLightPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private mapW: number;

  // Program + uniforms
  private lightProg: WebGLProgram;
  private uLightCam: WebGLUniformLocation;
  private uRadiusMultiplier: WebGLUniformLocation;
  private uRadiusArr: WebGLUniformLocation;
  private uIntensityArr: WebGLUniformLocation;
  private uFalloffPower: WebGLUniformLocation;

  // Single instance buffer — units + structures packed together
  private lightVao: WebGLVertexArrayObject;
  private lightBuf: WebGLBuffer;
  private lightData: Float32Array;
  private lightCount = 0;
  private flashes: Flash[] = [];

  // Type config
  private typeToIdx = new Map<string, number>();
  private typeConfigs: (LightConfig | undefined)[];
  private typeNames: string[];
  private radiusArr = new Float32Array(MAX_LIGHT_TYPES);
  private intensityArr = new Float32Array(MAX_LIGHT_TYPES);
  private paletteData: Float32Array;

  // Per-frame nuke light smoothing: flat SMOOTH_SEG_STRIDE-wide tuples
  // (lightIdx, lastX, lastY, x, y) recorded each tick, lerped into the light
  // buffer in draw() so the glow tracks the per-frame-smoothed missile sprite.
  private smoothSegs: number[] = [];
  private lastUnitsUpdateMs = 0;
  /** Simulation tick duration in ms (Config.msPerTick). */
  private tickIntervalMs: number;

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    paletteData: Float32Array,
    settings: RenderSettings,
    config: Config,
  ) {
    this.gl = gl;
    this.settings = settings;
    this.paletteData = paletteData;
    this.mapW = header.mapWidth;
    this.tickIntervalMs = config.msPerTick();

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

    gl.bindVertexArray(null);
  }

  /** Pack all light-emitting entities into the instance buffer and upload. Called every tick. */
  updateLights(units: Map<number, UnitState>, tick: number): void {
    let count = 0;
    this.smoothSegs.length = 0;
    this.lastUnitsUpdateMs = performance.now();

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
      if (SMOOTHED_NUKE_TYPES.has(unit.unitType) && unit.lastPos !== unit.pos) {
        const lx = unit.lastPos % this.mapW;
        const ly = (unit.lastPos - lx) / this.mapW;
        this.smoothSegs.push(count, lx, ly, x, y);
      }
      const off = count * FLOATS_PER_LIGHT;
      const pOff = unit.ownerID * 4;
      this.lightData[off + 0] = x;
      this.lightData[off + 1] = y;
      // The part after the point: how much further a larger place shines.
      this.lightData[off + 2] =
        typeIdx + Math.min(0.9, (Math.max(1, unit.level) - 1) * LEVEL_REACH);
      const own = this.paletteData;
      this.lightData[off + 3] = cfg.r + (own[pOff] - cfg.r) * COUNTRY_SHARE;
      this.lightData[off + 4] = cfg.g + (own[pOff + 1] - cfg.g) * COUNTRY_SHARE;
      this.lightData[off + 5] = cfg.b + (own[pOff + 2] - cfg.b) * COUNTRY_SHARE;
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
      this.lightData.set([f.x, f.y, type, ...FLASH_COLOR], o);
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

  /** Lerp smoothed-nuke light positions lastPos→pos by wall-clock progress
   *  through the current tick and re-upload only the affected instances. */
  private applySmoothing(): void {
    const segs = this.smoothSegs;
    if (segs.length === 0) return;
    const alpha = Math.max(
      0,
      Math.min(
        1,
        (performance.now() - this.lastUnitsUpdateMs) / this.tickIntervalMs,
      ),
    );
    const data = this.lightData;
    let dirty = false;
    for (let i = 0; i < segs.length; i += SMOOTH_SEG_STRIDE) {
      const idx = segs[i];
      const off = idx * FLOATS_PER_LIGHT;
      data[off + 0] = segs[i + 1] + (segs[i + 3] - segs[i + 1]) * alpha;
      data[off + 1] = segs[i + 2] + (segs[i + 4] - segs[i + 2]) * alpha;
      dirty = true;
    }
    if (dirty && this.lightCount > 0) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lightBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.lightData,
        0,
        this.lightCount * FLOATS_PER_LIGHT,
      );
    }
  }

  /**
   * Render instanced point lights into the currently bound FBO.
   * Caller must set up additive blending and viewport.
   */
  draw(cameraMatrix: Float32Array): void {
    const flashes = this.packFlashes();
    if (this.lightCount + flashes === 0) return;

    this.applySmoothing();

    const gl = this.gl;
    const dn = this.settings.lighting;

    gl.useProgram(this.lightProg);
    gl.uniformMatrix3fv(this.uLightCam, false, cameraMatrix);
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
