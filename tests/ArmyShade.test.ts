import {
  SHADE_DOUBLINGS,
  SHADE_FROM,
  shadeOf,
  soldiersOf,
} from "@sovnation/engine-lib/game/ArmyShade";

describe("how dark so many soldiers are", () => {
  test("nothing under the first ones, and the darkest at 2,560 a tile", () => {
    expect(shadeOf(0)).toBe(0);
    expect(shadeOf(-3)).toBe(0);
    expect(shadeOf(Number.NaN)).toBe(0);
    expect(shadeOf(SHADE_FROM)).toBe(0);
    expect(shadeOf(SHADE_FROM * 2 ** SHADE_DOUBLINGS)).toBe(255);
    expect(shadeOf(1e9)).toBe(255);
  });

  test("twice as many is always an eighth of the scale darker", () => {
    for (let d = 12; d < 1280; d *= 1.07) {
      const step = shadeOf(2 * d) - shadeOf(d);
      expect(step).toBeGreaterThanOrEqual(31);
      expect(step).toBeLessThanOrEqual(33);
    }
  });

  test("more is never lighter, and the number can be read back", () => {
    let last = 0;
    for (let d = 1; d < 3000; d += 1) {
      const v = shadeOf(d);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
      if (d > 12 && d < 2500) {
        expect(soldiersOf(v) / d).toBeGreaterThan(0.93);
        expect(soldiersOf(v) / d).toBeLessThan(1.07);
      }
    }
    expect(soldiersOf(0)).toBe(0);
    expect(soldiersOf(255)).toBeGreaterThan(2400);
  });
});
