import { describe, expect, it } from "vitest";
import { boomAt } from "../../../../src/client/render/gl/influence/boom";

/** Land to the west of x = 100, the sea to the east. */
const shore = { isLand: (x: number) => x < 100 };
/** A river two tiles wide that runs along y = 50. */
const river = { isLand: (_x: number, y: number) => y < 50 || y > 51 };

describe("the boom before a port", () => {
  it("goes round the mouth of the port, on the water, to both shores", () => {
    const floats = boomAt(shore, 98.5, 50.5);
    expect(floats.length).toBeGreaterThan(10);
    for (const f of floats) expect(f.x).toBeGreaterThanOrEqual(100);
    const ys = floats.map((f) => f.y);
    expect(Math.min(...ys)).toBeLessThan(46);
    expect(Math.max(...ys)).toBeGreaterThan(55);
    // Beyond the end of its longest pier.
    expect(Math.max(...floats.map((f) => f.x))).toBeGreaterThan(106);
  });

  it("is laid from its middle outward, with a drum at each end", () => {
    const floats = boomAt(shore, 98.5, 50.5);
    expect(floats[0]).toMatchObject({ drum: true, late: 0 });
    const drums = floats.filter((f) => f.drum).length;
    expect(drums).toBeGreaterThanOrEqual(3);
    expect(drums).toBeLessThanOrEqual(7);
    const last = floats.reduce((a, b) => (b.late > a.late ? b : a));
    expect(last.drum).toBe(true);
    expect(last.late).toBeLessThanOrEqual(1);
  });

  it("bars a river on each side of the port", () => {
    const floats = boomAt(river, 60.5, 49.5);
    expect(floats.length).toBeLessThanOrEqual(6);
    expect(floats.filter((f) => f.drum)).toHaveLength(2);
    expect(floats.some((f) => f.x < 58)).toBe(true);
    expect(floats.some((f) => f.x > 63)).toBe(true);
    for (const f of floats)
      expect(river.isLand(0, Math.floor(f.y))).toBe(false);
  });

  it("is not there without water", () => {
    expect(boomAt({ isLand: () => true }, 60, 60)).toEqual([]);
  });
});
