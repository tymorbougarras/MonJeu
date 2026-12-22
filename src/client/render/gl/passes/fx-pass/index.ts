/**
 * FxPass — two independent GPU effect sub-passes:
 *   1. FxShockwavePass — the explosion a player chose for their nukes
 *      (cosmetics); without one, EffectsPass draws the game's own alone
 *   2. FxAttackRingPass — persistent rings at transport ship targets
 */

import type {
  AttackRingInput,
  DeadUnitFx,
  RendererConfig,
} from "../../../types";
import type { RenderSettings } from "../../RenderSettings";
import { GLContextLostError } from "../../utils/GlUtils";
import { FxAttackRingPass } from "./FxAttackRingPass";
import { nukeExplosionRadius } from "./FxSettings";
import {
  calculateExplosionDurationMs,
  FxShockwavePass,
} from "./FxShockwavePass";

export type { AttackRingInput } from "../../../types";
export { calculateExplosionDurationMs };

// What FxPass calls on each sub-pass. A sub-pass whose program fails to build
// is replaced by a no-op of the same shape (see buildOptional).
type ShockwavePass = Pick<
  FxShockwavePass,
  "pushNukeShockwave" | "tick" | "draw" | "setTimeFn" | "clear" | "dispose"
>;
type AttackRingPass = Pick<
  FxAttackRingPass,
  "update" | "tick" | "draw" | "clear" | "dispose"
>;

const noop = () => {};
const NOOP_SHOCKWAVE_PASS: ShockwavePass = {
  pushNukeShockwave: noop,
  tick: noop,
  draw: noop,
  setTimeFn: noop,
  clear: noop,
  dispose: noop,
};
const NOOP_ATTACK_RING_PASS: AttackRingPass = {
  update: noop,
  tick: noop,
  draw: noop,
  clear: noop,
  dispose: noop,
};

/**
 * Build a cosmetic sub-pass, or fall back to a no-op when its shader program
 * won't compile or link. Some drivers (Adreno 6xx/7xx under ANGLE) reject a
 * program with no info log; a player without explosions can still play, one
 * whose renderer setup threw cannot. The failure is still logged, so
 * telemetry keeps naming the program. A lost context is not a shader problem
 * and nothing else would draw either, so that one still propagates.
 */
function buildOptional<T>(build: () => T, fallback: T): T {
  try {
    return build();
  } catch (e) {
    if (e instanceof GLContextLostError) throw e;
    console.error(e);
    return fallback;
  }
}

export class FxPass {
  private shockwavePass: ShockwavePass;
  private attackRingPass: AttackRingPass;
  private mapW: number;
  private settings: RenderSettings;
  private timeFn: () => number = () => performance.now();

  constructor(
    gl: WebGL2RenderingContext,
    header: RendererConfig,
    settings: RenderSettings,
  ) {
    this.mapW = header.mapWidth;
    this.settings = settings;
    this.shockwavePass = buildOptional(
      () => new FxShockwavePass(gl, settings),
      NOOP_SHOCKWAVE_PASS,
    );
    this.attackRingPass = buildOptional(
      () => new FxAttackRingPass(gl, settings),
      NOOP_ATTACK_RING_PASS,
    );
  }

  applyDeadUnits(deadUnits: DeadUnitFx[]): void {
    const now = this.timeFn();
    for (const unit of deadUnits) {
      if (unit.explosion === undefined || !unit.reachedTarget) continue;
      const radius = nukeExplosionRadius(this.settings.fx, unit.unitType);
      if (radius === undefined) continue;
      const x = unit.pos % this.mapW;
      this.shockwavePass.pushNukeShockwave(
        x,
        (unit.pos - x) / this.mapW,
        radius,
        unit.explosion,
      );
    }
  }

  updateAttackRings(rings: AttackRingInput[]): void {
    this.attackRingPass.update(rings);
  }

  // -------------------------------------------------------------------------
  // Per-frame
  // -------------------------------------------------------------------------

  tick(): void {
    this.shockwavePass.tick();
    this.attackRingPass.tick();
  }

  draw(cameraMatrix: Float32Array, zoom: number): void {
    this.shockwavePass.draw(cameraMatrix);
    this.attackRingPass.draw(cameraMatrix, zoom);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  setTimeFn(fn: () => number): void {
    this.timeFn = fn;
    this.shockwavePass.setTimeFn(fn);
  }

  clear(): void {
    this.shockwavePass.clear();
    this.attackRingPass.clear();
  }

  dispose(): void {
    this.shockwavePass.dispose();
    this.attackRingPass.dispose();
  }
}
