import { GameMap } from "@sovnation/engine-api/game/GameMap";
import { describe, expect, it } from "vitest";
import { hasWaterLineOfSight } from "../packages/engine/src/execution/utils/WaterLineOfSight";

// 10x5 grid: water everywhere except a land wall at x = 5, y = 0..3.
const W = 10;
const land = (x: number, y: number) => x === 5 && y <= 3;
const map = {
  x: (t: number) => t % W,
  y: (t: number) => Math.floor(t / W),
  ref: (x: number, y: number) => y * W + x,
  isWater: (t: number) => !land(t % W, Math.floor(t / W)),
} as unknown as GameMap;

describe("hasWaterLineOfSight", () => {
  it("sees across open water", () => {
    expect(hasWaterLineOfSight(map, map.ref(0, 1), map.ref(4, 3))).toBe(true);
    expect(hasWaterLineOfSight(map, map.ref(0, 4), map.ref(9, 4))).toBe(true);
  });

  it("is blocked by land in between", () => {
    expect(hasWaterLineOfSight(map, map.ref(2, 1), map.ref(8, 1))).toBe(false);
    expect(hasWaterLineOfSight(map, map.ref(8, 2), map.ref(1, 0))).toBe(false);
  });

  it("sees itself", () => {
    expect(hasWaterLineOfSight(map, map.ref(3, 3), map.ref(3, 3))).toBe(true);
  });
});
