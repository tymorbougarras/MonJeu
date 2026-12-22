import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import { describe, expect, it } from "vitest";
import { RailroadCache } from "../../../../src/client/render/frame/RailroadCache";

const W = 50;

function updates(type: GameUpdateType, event: object): GameUpdateViewData {
  return { updates: { [type]: [event] } } as unknown as GameUpdateViewData;
}
const nothing = { updates: {} } as unknown as GameUpdateViewData;

describe("RailroadCache", () => {
  it("tells the rows that changed, and no others", () => {
    const cache = new RailroadCache(W, 40);
    // A north-south line, rows 5 to 30: it is laid from both ends.
    const tiles = Array.from({ length: 26 }, (_, i) => (5 + i) * W + 10);
    let before = cache.railroadState.slice();
    const step = (gu: GameUpdateViewData) => {
      cache.clearDirty();
      cache.apply(gu);
      let min = Infinity;
      let max = -1;
      cache.railroadState.forEach((v, i) => {
        if (v === before[i]) return;
        min = Math.min(min, Math.floor(i / W));
        max = Math.max(max, Math.floor(i / W));
      });
      expect([cache.dirtyRowMin, cache.dirtyRowMax]).toEqual([min, max]);
      expect(cache.railroadDirty).toBe(max >= 0);
      before = cache.railroadState.slice();
    };
    step(updates(GameUpdateType.RailroadConstructionEvent, { id: 1, tiles }));
    for (let i = 0; i < 8; i++) step(nothing);
    expect(cache.railroadState.filter((v) => v !== 0)).toHaveLength(26);
    step(updates(GameUpdateType.RailroadDestructionEvent, { id: 1 }));
    expect(cache.railroadState.every((v) => v === 0)).toBe(true);
  });

  it("shows the rails of a resumed game whole at once, and lays the next", () => {
    const cache = new RailroadCache(W, 40, true);
    const laid = () => cache.railroadState.filter((v) => v !== 0).length;
    const line = (row: number) =>
      Array.from({ length: 26 }, (_, i) => row * W + 5 + i);
    const build = (id: number, tiles: number[]) =>
      updates(GameUpdateType.RailroadConstructionEvent, { id, tiles });
    cache.apply(build(1, line(10)));
    expect(laid()).toBe(26);
    cache.apply(build(2, line(20)));
    expect(laid()).toBeGreaterThan(26);
    expect(laid()).toBeLessThan(52);
  });
});
