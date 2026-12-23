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

  describe("the lines of its tracks", () => {
    /** From (5, 5) east, then south. */
    const tiles = [
      ...Array.from({ length: 21 }, (_, i) => 5 * W + 5 + i),
      ...Array.from({ length: 20 }, (_, i) => (6 + i) * W + 25),
    ];
    const built = () => {
      const cache = new RailroadCache(W, 40, true);
      const id = 1;
      cache.apply(
        updates(GameUpdateType.RailroadConstructionEvent, { id, tiles }),
      );
      return cache;
    };
    const points = ({ xs, ys }: { xs: Float32Array; ys: Float32Array }) =>
      Array.from(xs, (x, i) => [x, ys[i]]);
    /** Cut in the middle of its bend by a new station. */
    const cut = () => {
      const cache = built();
      const before = points(cache.rails.get(1)!.line);
      const under = cache.railroadState.slice();
      cache.apply(
        updates(GameUpdateType.RailroadSnapEvent, {
          ...{ originalId: 1, newId1: 2, newId2: 3 },
          ...{ tiles1: tiles.slice(0, 19), tiles2: tiles.slice(19) },
        }),
      );
      return { cache, before, under };
    };

    it("stay where they are when a station joins them", () => {
      const { cache, before, under } = cut();
      const [one, two] = [2, 3].map((id) => cache.rails.get(id)!);
      expect([...points(one.line), ...points(two.line)]).toEqual(before);
      expect(one.line.at[0]).toBe(0);
      expect(two.line.at[0]).toBe(0);
      expect(cache.railroadState).toEqual(under);
    });

    it("are those that trains take, either way", () => {
      const { cache, before } = cut();
      const two = tiles.slice(19);
      const near = (x: number, y: number) =>
        Math.min(...before.map(([bx, by]) => Math.hypot(bx - x, by - y)));
      for (const path of [two, [...two].reverse()]) {
        const way = cache.lineOf(path, [path.length]);
        const [first, last] = [path[0], path[path.length - 1]];
        const ends = [first === two[0], last === two[0]];
        const p = points(way);
        // Its end is on the line, not on the game's tile.
        const cutEnd = ends[0] ? p[0] : p[p.length - 1];
        expect(cutEnd).toEqual(before[19]);
        for (const [x, y] of p) expect(near(x, y)).toBeLessThan(0.52);
      }
    });

    it("end where they end: no train crosses the country between two", () => {
      const cache = built();
      // The station's own tile, four from the rails that it joined.
      const station = 9 * W + 5;
      const way = cache.lineOf([station, ...tiles], [1, 1 + tiles.length]);
      expect(way.doors).toEqual([]);
      expect(way.stands[0]).toBe(0);
      expect(points(way)[0]).toEqual([5, 5]);

      // The next railroad begins five tiles from the end of this one.
      const next = Array.from({ length: 12 }, (_, i) => (25 + i) * W + 30);
      const path = [...tiles, ...next];
      const over = cache.lineOf(path, [tiles.length, path.length]);
      expect(over.doors).toHaveLength(1);
      const door = over.doors[0];
      const p = points(over);
      expect(p[door - 1]).toEqual([25, 25]);
      expect(p[door]).toEqual([30, 25]);
      expect(over.at[door]).toBe(over.at[door - 1]);
      expect(over.stands[0]).toBe(over.at[door]);
    });
  });
});
