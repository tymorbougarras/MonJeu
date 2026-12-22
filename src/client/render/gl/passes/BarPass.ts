/**
 * BarPass — what is left of a damaged ship, as a thin line over it, and its
 * rank, as gold pips under that line. Two draw calls (they share one program
 * and one instance buffer). What buildings count is on their tokens
 * (StructureRings.ts).
 *
 * Both are discreet: a few tiles wide, but always a pixel or two thick, and
 * from afar only those of the player's own ships.
 */

import type { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { maxHealthWithVeterancy } from "@sovnation/engine-lib/game/Veterancy";
import type { UnitState } from "../../types";
import type { RenderSettings } from "../RenderSettings";
import type { Course } from "../units/Courses";
import { displayDpr } from "../utils/Dpr";
import { createProgram } from "../utils/GlUtils";

import barFragSrc from "../shaders/bar/bar.frag.glsl?raw";
import barVertSrc from "../shaders/bar/bar.vert.glsl?raw";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const FLOATS_PER_INSTANCE = 5; // x, y, progress; x, y a tick ago
const BYTES_PER_INSTANCE = FLOATS_PER_INSTANCE * 4;
/** From this zoom on every ship has its line (CSS pixels a tile); from
 *  farther, only mine. */
const BARS_FROM = 1.4;

/**
 * Share of its health a unit has left (1 = none lost). Each kind of ship has
 * its own hull, and a veteran's is stronger: as UnitImpl.maxHealth().
 */
export function healthLeft(
  unit: Pick<UnitState, "unitType" | "health" | "veterancy">,
  config: Config,
): number {
  const full = maxHealthWithVeterancy(
    config.unitInfo(unit.unitType as UnitType).maxHealth ?? 1,
    unit.veterancy,
    config.warshipVeterancyHealthBonus(),
  );
  return Math.min(1, (unit.health ?? full) / full);
}

// ---------------------------------------------------------------------------
// BarPass
// ---------------------------------------------------------------------------

export class BarPass {
  private gl: WebGL2RenderingContext;
  private settings: RenderSettings;
  private program: WebGLProgram;
  private maxBars = 2048;

  private uCamera: WebGLUniformLocation;
  private uAlong: WebGLUniformLocation;
  private uBarSize: WebGLUniformLocation;
  private uBarOffset: WebGLUniformLocation;
  private uBorderWidth: WebGLUniformLocation;
  private uThresholds: WebGLUniformLocation;
  private uColorRed: WebGLUniformLocation;
  private uColorOrange: WebGLUniformLocation;
  private uColorYellow: WebGLUniformLocation;
  private uColorGreen: WebGLUniformLocation;
  private uSolid: WebGLUniformLocation;
  private uSolidColor: WebGLUniformLocation;
  private uPipStride: WebGLUniformLocation;

  private vao: WebGLVertexArrayObject;
  private instanceBuf: WebGLBuffer;

  private healthData: Float32Array;
  private healthCount = 0;
  private healthOfMine = 0;
  private veterancyData: Float32Array;
  private veterancyCount = 0;

  constructor(
    gl: WebGL2RenderingContext,
    settings: RenderSettings,
    private config: Config,
    /** Where a unit is drawn, if it shows. */
    private readonly courseNow: (unitID: number) => Course | undefined,
  ) {
    this.gl = gl;
    this.settings = settings;

    // --- Shader program ---
    this.program = createProgram(gl, barVertSrc, barFragSrc, "BarPass");
    this.uCamera = gl.getUniformLocation(this.program, "uCamera")!;
    this.uAlong = gl.getUniformLocation(this.program, "uAlong")!;
    this.uBarSize = gl.getUniformLocation(this.program, "uBarSize")!;
    this.uBarOffset = gl.getUniformLocation(this.program, "uBarOffset")!;
    this.uBorderWidth = gl.getUniformLocation(this.program, "uBorderWidth")!;
    this.uThresholds = gl.getUniformLocation(this.program, "uThresholds")!;
    this.uColorRed = gl.getUniformLocation(this.program, "uColorRed")!;
    this.uColorOrange = gl.getUniformLocation(this.program, "uColorOrange")!;
    this.uColorYellow = gl.getUniformLocation(this.program, "uColorYellow")!;
    this.uColorGreen = gl.getUniformLocation(this.program, "uColorGreen")!;
    this.uSolid = gl.getUniformLocation(this.program, "uSolid")!;
    this.uSolidColor = gl.getUniformLocation(this.program, "uSolidColor")!;
    this.uPipStride = gl.getUniformLocation(this.program, "uPipStride")!;

    // --- Instance data buffers (CPU-side) ---
    this.healthData = new Float32Array(this.maxBars * FLOATS_PER_INSTANCE);
    this.veterancyData = new Float32Array(this.maxBars * FLOATS_PER_INSTANCE);

    // --- VAO: unit quad + instanced data ---
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);

    // Quad vertices (2 triangles)
    const quadBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]),
      gl.STATIC_DRAW,
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // Instance buffer (dynamic)
    this.instanceBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.maxBars * BYTES_PER_INSTANCE,
      gl.DYNAMIC_DRAW,
    );
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, BYTES_PER_INSTANCE, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 2, gl.FLOAT, false, BYTES_PER_INSTANCE, 12);
    gl.vertexAttribDivisor(2, 1);

    gl.bindVertexArray(null);
  }

  private localPlayerID = 0;
  setLocalPlayer(id: number): void {
    this.localPlayerID = id;
  }

  /** Rebuild bar instance data from current unit state. */
  updateBars(mobileUnits: Map<number, UnitState>): void {
    this.healthCount = 0;
    this.veterancyCount = 0;
    // Mine first: from afar the others' are not drawn.
    this.addBars(mobileUnits, true);
    this.healthOfMine = this.healthCount;
    this.addBars(mobileUnits, false);
  }

  private addBars(mobileUnits: Map<number, UnitState>, mine: boolean): void {
    // Only ships carry health among mobile units.
    for (const unit of mobileUnits.values()) {
      if ((unit.ownerID === this.localPlayerID) !== mine) continue;
      if (unit.health === null || unit.health <= 0) continue;
      const left = healthLeft(unit, this.config);
      if (left >= 1 && unit.veterancy <= 0) continue;
      const course = this.courseNow(unit.id);
      // Not drawn: a submarine of someone else's, under water.
      if (course === undefined) continue;
      if (left < 1 && this.healthCount < this.maxBars) {
        this.push(this.healthData, this.healthCount++, course, left);
      }
      // One gold pip a level: its place in the row is read by the shader.
      for (let slot = 0; slot < unit.veterancy; slot++) {
        if (this.veterancyCount >= this.maxBars) break;
        this.push(this.veterancyData, this.veterancyCount++, course, slot);
      }
    }
  }

  /** Render bars. Call once per frame after FX, before names. */
  draw(cameraMat: Float32Array, zoom: number, along: number): void {
    const css = zoom / displayDpr();
    const near = css >= BARS_FROM;
    const health = near ? this.healthCount : this.healthOfMine;
    const pips = near ? this.veterancyCount : 0;
    if (health === 0 && pips === 0) return;

    const gl = this.gl;
    const b = this.settings.bar;

    gl.useProgram(this.program);
    gl.uniformMatrix3fv(this.uCamera, false, cameraMat);
    gl.uniform1f(this.uAlong, along);
    gl.uniform1f(this.uSolid, 0); // health/progress bars use the colored path
    // Tiles, but never less than what can be seen.
    const barW = Math.max(b.healthBarW, 11 / css);
    const barH = Math.max(b.healthBarH, 2 / css);
    const barY = b.healthBarOffsetY - 4 / css;
    gl.uniform1f(this.uBorderWidth, Math.max(b.borderWidth, 0.75 / css));
    gl.uniform3f(this.uThresholds, b.threshold1, b.threshold2, b.threshold3);
    gl.uniform3f(this.uColorRed, b.colorRedR, b.colorRedG, b.colorRedB);
    gl.uniform3f(
      this.uColorOrange,
      b.colorOrangeR,
      b.colorOrangeG,
      b.colorOrangeB,
    );
    gl.uniform3f(
      this.uColorYellow,
      b.colorYellowR,
      b.colorYellowG,
      b.colorYellowB,
    );
    gl.uniform3f(this.uColorGreen, b.colorGreenR, b.colorGreenG, b.colorGreenB);
    gl.bindVertexArray(this.vao);

    // Health bars
    if (health > 0) {
      gl.uniform2f(this.uBarSize, barW, barH);
      gl.uniform2f(this.uBarOffset, -barW / 2, barY - barH);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.healthData.subarray(0, health * FLOATS_PER_INSTANCE),
      );
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, health);
    }

    // Rank pips, in a row under the line
    if (pips > 0) {
      gl.uniform1f(this.uSolid, 1);
      gl.uniform3f(this.uSolidColor, b.veterancyR, b.veterancyG, b.veterancyB);
      const pip = Math.max(b.veterancyPipSize, 2 / css);
      gl.uniform1f(this.uPipStride, pip * 1.6);
      gl.uniform2f(this.uBarSize, pip, pip);
      gl.uniform2f(this.uBarOffset, -barW / 2, barY + pip * 0.5);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instanceBuf);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.veterancyData.subarray(0, pips * FLOATS_PER_INSTANCE),
      );
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pips);
    }

    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
    this.gl.deleteBuffer(this.instanceBuf);
    this.gl.deleteVertexArray(this.vao);
  }

  // ---- Private ----

  private push(
    into: Float32Array,
    index: number,
    c: Course,
    value: number,
  ): void {
    const off = index * FLOATS_PER_INSTANCE;
    into[off] = c.x;
    into[off + 1] = c.y;
    into[off + 2] = value;
    into[off + 3] = c.lastX;
    into[off + 4] = c.lastY;
  }
}
