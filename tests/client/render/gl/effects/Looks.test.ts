import { afterEach, describe, expect, it } from "vitest";
import { spread } from "../../../../../src/client/render/gl/effects/airborne";
import { WakePower } from "../../../../../src/client/render/gl/passes/WakePass";
import { drawnSize } from "../../../../../src/client/render/gl/units/UnitLooks";
import {
  effectPixel,
  farCell,
} from "../../../../../src/client/render/gl/utils/EffectPixel";

const ZOOMS = [0.2, 0.5, 1, 1.8, 3, 5, 8, 14, 20];

describe("how big things are drawn", () => {
  afterEach(() => {
    delete (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
  });

  it("never draws a pixel too small to be one", () => {
    for (const zoom of ZOOMS) {
      const px = effectPixel(zoom) * zoom;
      expect(px).toBeGreaterThanOrEqual(1.6);
      if (effectPixel(zoom) > 0.5) expect(px).toBeLessThan(3.2);
    }
  });

  it("keeps the cells of far drawings whole on every screen", () => {
    for (const ratio of [1, 1.25, 1.5, 2, 3]) {
      (globalThis as { devicePixelRatio?: number }).devicePixelRatio = ratio;
      for (const zoom of ZOOMS) {
        const device = farCell(zoom) * zoom * ratio;
        expect(device).toBeCloseTo(Math.round(device), 6);
        expect(device / ratio).toBeGreaterThan(1.5);
      }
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

describe("places kept from afar", () => {
  it("keeps every place, the first ones well apart", () => {
    const spots = Array.from({ length: 40 }, (_, i) => ({
      x: (i * 17) % 48,
      y: (i * 29) % 30,
    }));
    const kept = spread(spots);
    expect(new Set(kept).size).toBe(40);
    const [a, b, c] = kept;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(20);
    expect(Math.hypot(b.x - c.x, b.y - c.y)).toBeGreaterThan(20);
    expect(spread([])).toEqual([]);
  });
});

describe("wakes", () => {
  it("grow with way on, and die down once the ship stops", () => {
    const power = new WakePower();
    let now = 0;
    for (let t = 0; t < 30; t++) {
      now = power.of(1, true);
      power.turn();
    }
    expect(now).toBe(1);
    for (let t = 0; t < 60; t++) {
      now = power.of(1, false);
      power.turn();
    }
    expect(now).toBeLessThan(0.05);
  });
});
