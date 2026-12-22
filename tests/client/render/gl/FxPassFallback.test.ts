/**
 * FxPass when a sub-pass's shader program fails to build.
 *
 * Some Adreno drivers fail to link a program with no info log. These effects
 * are cosmetic, so FxPass must still construct (renderer setup goes on) and every call routed to the failed sub-pass must be a no-op,
 * while the sub-passes that did build keep working. A lost context is not a
 * shader problem and still propagates.
 *
 * The sub-pass classes are replaced: only their constructors' outcome matters
 * here, and the real ones need a full WebGL2 context.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RenderSettings } from "../../../../src/client/render/gl/RenderSettings";
import { GLContextLostError } from "../../../../src/client/render/gl/utils/GlUtils";
import type { RendererConfig } from "../../../../src/client/render/types";

const failures = vi.hoisted(() => ({
  shockwave: null as Error | null,
  attackRing: null as Error | null,
}));
const calls = vi.hoisted(() => [] as string[]);

function recorder(name: string, failure: () => Error | null) {
  return class {
    constructor() {
      const err = failure();
      if (err) throw err;
      return new Proxy(this, {
        get: (_t, method) => () => {
          calls.push(`${name}.${String(method)}`);
        },
      });
    }
  };
}

vi.mock(
  "../../../../src/client/render/gl/passes/fx-pass/FxShockwavePass",
  () => ({
    FxShockwavePass: recorder("shockwave", () => failures.shockwave),
    calculateExplosionDurationMs: () => 0,
  }),
);
vi.mock(
  "../../../../src/client/render/gl/passes/fx-pass/FxAttackRingPass",
  () => ({
    FxAttackRingPass: recorder("attackRing", () => failures.attackRing),
  }),
);

const { FxPass } =
  await import("../../../../src/client/render/gl/passes/fx-pass");

const linkError = (name: string) =>
  new Error(
    `Program link error [${name}, GPU: ANGLE (Qualcomm, Adreno (TM) 642, OpenGL ES 3.2)]: (no info log, glGetError=0)`,
  );

function makeFxPass() {
  const settings = {
    fx: { nukeRadiusAtom: 10, nukeRadiusHydro: 20, nukeRadiusMirv: 5 },
  } as unknown as RenderSettings;
  const header = { mapWidth: 100 } as unknown as RendererConfig;
  return new FxPass({} as WebGL2RenderingContext, header, settings);
}

function exercise(fx: InstanceType<typeof FxPass>) {
  fx.setTimeFn(() => 0);
  fx.applyDeadUnits([
    {
      unitType: "Atom Bomb",
      pos: 205,
      reachedTarget: true,
      ownerSmallID: 1,
      explosion: {
        type: "shockwave",
        colors: [[1, 1, 1]],
        maxRadius: 40,
        speed: 60,
        thickness: 4,
        transitionSpeed: 0,
      },
    },
    { unitType: "Warship", pos: 5, reachedTarget: false, ownerSmallID: 1 },
  ]);
  fx.updateAttackRings([]);
  fx.tick();
  fx.draw(new Float32Array(16), 1);
  fx.clear();
  fx.dispose();
}

describe("FxPass sub-pass fallback", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    failures.shockwave = failures.attackRing = null;
    calls.length = 0;
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it("keeps the attack rings when FxShockwavePass fails to link", () => {
    const err = linkError("FxShockwavePass");
    failures.shockwave = err;

    const fx = makeFxPass();
    expect(() => exercise(fx)).not.toThrow();

    expect(calls.some((c) => c.startsWith("shockwave."))).toBe(false);
    expect(calls).toContain("attackRing.update");
    expect(calls).toContain("attackRing.draw");
    // Still reported, so telemetry keeps naming the program.
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(err);
  });

  it("falls back for the attack rings too", () => {
    failures.attackRing = linkError("FxAttackRingPass");

    const fx = makeFxPass();
    expect(() => exercise(fx)).not.toThrow();

    expect(calls).toContain("shockwave.pushNukeShockwave");
    expect(calls).toContain("shockwave.draw");
    expect(calls.some((c) => c.startsWith("attackRing."))).toBe(false);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it("still throws on a lost context", () => {
    failures.shockwave = new GLContextLostError("link");

    expect(() => makeFxPass()).toThrow(GLContextLostError);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
