import { describe, expect, it } from "vitest";
import { WakePower } from "../../../../../src/client/render/gl/passes/WakePass";
import { drawnSize } from "../../../../../src/client/render/gl/units/UnitLooks";
import { effectPixel } from "../../../../../src/client/render/gl/utils/EffectPixel";

const ZOOMS = [0.2, 0.5, 1, 1.8, 3, 5, 8, 14, 20];

describe("how big things are drawn", () => {
  it("never draws a pixel too small to be one", () => {
    for (const zoom of ZOOMS) {
      const px = effectPixel(zoom) * zoom;
      expect(px).toBeGreaterThanOrEqual(1.6);
      if (effectPixel(zoom) > 0.5) expect(px).toBeLessThan(3.2);
    }
  });

  it("keeps a carrier plainly bigger than a warship at any zoom", () => {
    for (const zoom of ZOOMS) {
      const carrier = drawnSize("Aircraft Carrier", zoom).length;
      const warship = drawnSize("Warship", zoom).length;
      const trader = drawnSize("Trade Ship", zoom).length;
      expect(carrier).toBeGreaterThan(warship * 1.4);
      expect(warship).toBeGreaterThan(trader * 1.8);
    }
  });
});

describe("wakes", () => {
  it("grow once a tick, however often they are asked for", () => {
    const power = new WakePower();
    const once = power.of(1, true);
    expect(power.of(1, true)).toEqual(once);
    power.turn();
    expect(power.of(1, true)[0]).toBe(once[1]);
  });

  it("grow with way on, and die down once the ship stops", () => {
    const power = new WakePower();
    let now = 0;
    for (let t = 0; t < 30; t++) {
      [, now] = power.of(1, true);
      power.turn();
    }
    expect(now).toBe(1);
    for (let t = 0; t < 60; t++) {
      [, now] = power.of(1, false);
      power.turn();
    }
    expect(now).toBeLessThan(0.05);
  });
});
