import { describe, expect, it } from "vitest";
import { builtLandFootprint } from "../../../../src/client/render/gl/passes/BuiltLandPass";

describe("built land footprints", () => {
  it("lays towns, fields and a runway around the right structures", () => {
    expect(builtLandFootprint("City", 1)?.kind).toBe(0);
    expect(builtLandFootprint("Port", 1)?.kind).toBe(0);
    expect(builtLandFootprint("Factory", 1)?.kind).toBe(0);
    expect(builtLandFootprint("Farm", 1)?.kind).toBe(1);
    expect(builtLandFootprint("Grain Fields", 1)?.kind).toBe(1);
    expect(builtLandFootprint("Plantation", 1)?.kind).toBe(1);
    expect(builtLandFootprint("Airport", 1)?.kind).toBe(2);
  });

  it("leaves military sites and units bare", () => {
    for (const t of [
      "Defense Post",
      "SAM Launcher",
      "Missile Silo",
      "Warship",
    ]) {
      expect(builtLandFootprint(t, 1)).toBeNull();
    }
  });

  it("grows a town with its level, up to a cap", () => {
    const r1 = builtLandFootprint("City", 1)!.radius;
    const r3 = builtLandFootprint("City", 3)!.radius;
    expect(r3).toBeGreaterThan(r1);
    expect(builtLandFootprint("City", 50)!.radius).toBe(18);
    // Wider than the icon, which covers about eight tiles across.
    expect(r1).toBeGreaterThan(4);
  });
});
