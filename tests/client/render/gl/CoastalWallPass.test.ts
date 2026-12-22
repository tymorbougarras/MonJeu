import { describe, expect, it } from "vitest";
import {
  squaresOver,
  zoneInView,
} from "../../../../src/client/render/gl/passes/CoastalWallPass";
import { SHORE_SQUARE } from "../../../../src/client/render/gl/passes/TerrainPass";

const W = 4120;
const H = 2060;

describe("squaresOver", () => {
  it.each([
    [2000, 700, 60],
    [10, 5, 60],
    [W - 1, H - 1, 60],
    [2047, 1023, 16],
  ])("covers the zone around %i, %i and stays on the map", (x, y, radius) => {
    const grid = squaresOver({ x, y, radius }, W, H);
    const right = grid.x + grid.cols;
    const bottom = grid.y + grid.rows;
    expect(grid.x).toBeGreaterThanOrEqual(0);
    expect(grid.y).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(Math.ceil(W / SHORE_SQUARE));
    expect(bottom).toBeLessThanOrEqual(Math.ceil(H / SHORE_SQUARE));

    expect(grid.x * SHORE_SQUARE).toBeLessThanOrEqual(Math.max(0, x - radius));
    expect(grid.y * SHORE_SQUARE).toBeLessThanOrEqual(Math.max(0, y - radius));
    expect(right * SHORE_SQUARE).toBeGreaterThan(Math.min(W - 1, x + radius));
    expect(bottom * SHORE_SQUARE).toBeGreaterThan(Math.min(H - 1, y + radius));
  });
});

describe("zoneInView", () => {
  // 100 tiles by 50 around (500, 300), y down.
  const camera = new Float32Array([
    ...[2 / 100, 0, 0],
    ...[0, -2 / 50, 0],
    ...[(-500 * 2) / 100, (300 * 2) / 50, 1],
  ]);

  it("keeps the zones that reach into the view, and only those", () => {
    const at = (x: number, y: number) =>
      zoneInView({ x, y, radius: 20 }, camera);
    expect(at(500, 300)).toBe(true);
    expect(at(431, 300)).toBe(true);
    expect(at(569, 344)).toBe(true);
    expect(at(425, 300)).toBe(false);
    expect(at(500, 350)).toBe(false);
  });
});
