import { describe, expect, it } from "vitest";
import {
  Fx3DPass,
  mushroomSize,
} from "../../../../src/client/render/gl/passes/Fx3DPass";
import type {
  DeadUnitFx,
  UnitState,
} from "../../../../src/client/render/types";

/** A WebGL2 stand-in: every call succeeds and returns a fresh handle. */
function fakeGl(): WebGL2RenderingContext {
  return new Proxy(
    {},
    {
      get: (_t, prop) => {
        if (prop === "getShaderParameter" || prop === "getProgramParameter")
          return () => true;
        if (typeof prop === "string" && /^[A-Z_0-9]+$/.test(prop)) return 1;
        return () => ({});
      },
    },
  ) as unknown as WebGL2RenderingContext;
}

const W = 100;
const sam = (id: number, x: number, y: number) =>
  ({ id, unitType: "SAMMissile", pos: y * W + x, isActive: true }) as UnitState;
const dead = (unitType: string, reachedTarget: boolean): DeadUnitFx => ({
  unitType,
  pos: 5 * W + 5,
  reachedTarget,
  ownerSmallID: 1,
});

describe("3D effects", () => {
  it("sizes mushroom clouds by bomb", () => {
    expect(mushroomSize("Hydrogen Bomb")!).toBeGreaterThan(
      mushroomSize("Atom Bomb")!,
    );
    expect(mushroomSize("Atom Bomb")!).toBeGreaterThan(
      mushroomSize("MIRV Warhead")!,
    );
    expect(mushroomSize("SAMMissile")).toBeNull();
  });

  it("lays a smoke trail behind a SAM missile as it flies", () => {
    const pass = new Fx3DPass(fakeGl(), W);
    pass.updateUnits(new Map([[1, sam(1, 10, 10)]]));
    expect(pass.count).toBe(0);
    pass.updateUnits(new Map([[1, sam(1, 14, 12)]]));
    pass.updateUnits(new Map([[1, sam(1, 18, 14)]]));
    expect(pass.count).toBe(2);
  });

  it("bursts where a SAM hits or a nuke is shot down, clouds where one lands", () => {
    const pass = new Fx3DPass(fakeGl(), W);
    pass.applyDeadUnits(
      [
        dead("SAMMissile", true),
        dead("Atom Bomb", false),
        dead("Hydrogen Bomb", true),
        dead("Warship", false),
      ],
      100,
    );
    expect(pass.count).toBe(3);
  });

  it("skips explosions long past (a seek in a replay)", () => {
    const pass = new Fx3DPass(fakeGl(), W);
    pass.applyDeadUnits([{ ...dead("Atom Bomb", true), tickAge: 500 }], 100);
    expect(pass.count).toBe(0);
  });
});
