import { risingOf, spreadAt } from "src/client/render/gl/influence/rising";
import type { InfluenceVisual } from "src/client/render/types";
import { describe, expect, it } from "vitest";

const W = 300;

function land(x0: number, y0: number, w: number, h: number): number[] {
  const out: number[] = [];
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) out.push(y * W + x);
  }
  return out;
}

describe("the land a guerrilla rises on", () => {
  it("goes over from each hideout outward, and nothing beside it", () => {
    // Two pieces: what lies between them isn't theirs.
    const tiles = [...land(20, 30, 40, 30), ...land(70, 30, 10, 30)];
    const { area, order, hideouts } = risingOf(tiles, W, 5)!;
    expect(area).toEqual({ minX: 20, minY: 30, maxX: 80, maxY: 60 });
    const at = (x: number, y: number) => order[(y - 30) * 60 + x - 20];
    expect(at(65, 40)).toBe(0);
    expect(tiles.every((t) => at(t % W, Math.floor(t / W)) > 0)).toBe(true);
    expect(hideouts.length).toBeGreaterThan(4);
    expect(hideouts.length).toBeLessThan(10);
    for (const h of hideouts) {
      expect(tiles).toContain(h.y * W + h.x);
      expect(at(h.x, h.y)).toBeLessThan(60);
    }
    expect(Math.max(...order)).toBeGreaterThan(200);
  });

  it("has a hideout or two on the smallest land, and none without land", () => {
    expect(risingOf(land(5, 5, 6, 5), W, 1)!.hideouts).toHaveLength(1);
    expect(risingOf([], W, 1)).toBeNull();
  });

  it("spreads with the guerrilla, shrinks as they are chased, then goes", () => {
    const v = { progress: 0, endedTick: null } as InfluenceVisual;
    expect(spreadAt(v, 10, 70, 10).spread).toBe(0);
    const early = spreadAt(v, 10, 70, 15);
    const late = spreadAt({ ...v, progress: 0.9 }, 10, 70, 65);
    const chased = spreadAt({ ...v, progress: 0.4 }, 10, 70, 65);
    expect(early.spread).toBeGreaterThan(0.2);
    expect(late.spread).toBeGreaterThan(1);
    expect(chased.spread).toBeLessThan(late.spread);
    expect(late.left).toBe(1);
    const over = { ...v, endedTick: 700 };
    expect(spreadAt(over, 10, 70, 71).left).toBeLessThan(1);
    expect(spreadAt(over, 10, 70, 80).left).toBe(0);
  });
});
