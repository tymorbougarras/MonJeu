import { type Ground, waysOut } from "src/client/render/gl/influence/levy";
import { describe, expect, it } from "vitest";

const ME = 1;
const NEIGHBOUR = 2;

/** Mine from 0 to 99; the sea north of row 0, a neighbour east of 99. */
const ground: Ground = {
  isLand: (_x, y) => y >= 0,
  ownerAt: (x, y) =>
    x >= 0 && x < 100 && y >= 0 && y < 200 ? ME : x >= 100 ? NEIGHBOUR : 0,
};

describe("the ways soldiers leave a town by", () => {
  it("go to the nearest border, two of them well apart", () => {
    const [first, second, ...more] = waysOut(ground, ME, 85, 12);
    expect(more).toHaveLength(0);
    expect(first.x).toBeGreaterThan(0.9);
    expect(first.far).toBeGreaterThanOrEqual(13);
    expect(first.far).toBeLessThan(17);
    expect(second.y).toBeLessThan(-0.7);
  });

  it("prefer a border to a shore a little nearer", () => {
    expect(waysOut(ground, ME, 86, 12, 1)[0].x).toBeGreaterThan(0.9);
    expect(waysOut(ground, ME, 40, 12, 1)[0].y).toBeLessThan(-0.9);
  });

  it("cross a river that runs through their own country", () => {
    const river: Ground = {
      ...ground,
      isLand: (x, y) => ground.isLand(x, y) && (x < 88 || x > 91),
    };
    const [first] = waysOut(river, ME, 80, 100);
    expect(first.x).toBeGreaterThan(0.9);
    expect(80 + first.far).toBeGreaterThan(96);
  });

  it("are none in the middle of a vast country, or right on the border", () => {
    const endless: Ground = { isLand: () => true, ownerAt: () => ME };
    expect(waysOut(endless, ME, 50, 50)).toHaveLength(0);
    const far = waysOut(ground, ME, 98.5, 100);
    expect(far.every((w) => w.x < 0.5)).toBe(true);
  });
});
