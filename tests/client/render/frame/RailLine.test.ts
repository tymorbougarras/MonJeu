import { describe, expect, it } from "vitest";
import {
  type RailLine,
  railLine,
} from "../../../../src/client/render/frame/RailLine";

const W = 300;

/** Goes by legs of [dx, dy], from (100, 100). */
function walk(...legs: [number, number][]): number[] {
  let x = 100;
  let y = 100;
  const tiles = [y * W + x];
  for (const [dx, dy] of legs) {
    for (let i = 0; i < Math.abs(dx) + Math.abs(dy); i++) {
      x += Math.sign(dx);
      y += Math.sign(dy);
      tiles.push(y * W + x);
    }
  }
  return tiles;
}

const points = ({ xs, ys }: RailLine) =>
  Array.from(xs, (x, i): [number, number] => [x, ys[i]]);

/** How much it turns from one tile to the next, at the most, radians. */
function sharpest(line: RailLine): number {
  const p = points(line);
  let most = 0;
  for (let i = 2; i < p.length; i++) {
    const a = Math.atan2(p[i - 1][1] - p[i - 2][1], p[i - 1][0] - p[i - 2][0]);
    const b = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]);
    most = Math.max(
      most,
      Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))),
    );
  }
  return most;
}

describe("the line of a railroad", () => {
  it("is the tiles themselves where they go straight", () => {
    const line = railLine(walk([40, 0]), W);
    for (const [i, [x, y]] of points(line).entries()) {
      expect(x).toBeCloseTo(100 + i);
      expect(y).toBeCloseTo(100);
      expect(line.at[i]).toBeCloseTo(i);
    }
  });

  it("takes a square corner in a wide bend, near it", () => {
    const line = railLine(walk([40, 0], [0, 40]), W);
    expect(sharpest(line)).toBeLessThan(0.25);
    const corner = points(line)[40];
    const off = Math.hypot(corner[0] - 140, corner[1] - 100);
    expect(off).toBeGreaterThan(1.5);
    expect(off).toBeLessThan(5);
    // And is shorter for it.
    expect(line.at[80]).toBeLessThan(80);
    expect(line.at[80]).toBeGreaterThan(70);
  });

  it("begins and ends where the game says", () => {
    const line = railLine(walk([3, 0], [0, 30], [2, 0]), W);
    const p = points(line);
    expect(p[0]).toEqual([100, 100]);
    expect(p[p.length - 1]).toEqual([105, 130]);
  });

  it("is the same one from either end", () => {
    const tiles = walk([20, 0], [0, 17], [9, 0], [0, -6], [12, 0]);
    const there = points(railLine(tiles, W));
    const back = points(railLine([...tiles].reverse(), W));
    expect(back.reverse()).toEqual(there);
  });

  it("doesn't cut across the sea", () => {
    const tiles = walk([40, 0], [0, 40]);
    // The sea begins right inside the corner.
    const sea = (tile: number) => tile % W < 139 && Math.floor(tile / W) > 101;
    const wet = (line: RailLine) =>
      points(line).filter(([x, y]) => sea(Math.round(y) * W + Math.round(x)))
        .length;
    expect(wet(railLine(tiles, W))).toBeGreaterThan(0);
    expect(wet(railLine(tiles, W, sea))).toBe(0);
  });

  it("copes with next to nothing", () => {
    expect(points(railLine([505], W))).toEqual([[205, 1]]);
    expect(points(railLine([505, 506], W))).toHaveLength(2);
    expect(points(railLine([], W))).toEqual([]);
  });
});
