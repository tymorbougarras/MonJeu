import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AStar } from "@sovnation/engine/pathfinding/algorithms/AStar";
import { RailAdapter } from "@sovnation/engine/pathfinding/algorithms/AStar.Rail";
import { BFSGrid } from "@sovnation/engine/pathfinding/algorithms/BFS.Grid";
import { describe, expect, it } from "vitest";
import { createGameMap, L, W } from "./_fixtures";

/** The nodes in the order a search meets them, with how far they are. */
function plain(
  width: number,
  height: number,
  starts: number[],
  open: (node: number) => boolean,
  maxDistance: number,
): [number, number][] {
  const dist = new Map<number, number>(starts.map((s) => [s, 0]));
  const met = [...starts];
  for (const node of met) {
    const next = dist.get(node)! + 1;
    if (next > maxDistance) continue;
    const x = node % width;
    for (const n of [
      node >= width ? node - width : -1,
      node < (height - 1) * width ? node + width : -1,
      x !== 0 ? node - 1 : -1,
      x !== width - 1 ? node + 1 : -1,
    ]) {
      if (n < 0 || dist.has(n) || !open(n)) continue;
      dist.set(n, next);
      met.push(n);
    }
  }
  return met.map((node) => [node, dist.get(node)!]);
}

describe("BFSGrid", () => {
  it("meets the same nodes in the same order, as far as they are", () => {
    const random = new PseudoRandom(3);
    const width = 90;
    const height = 70;
    const grid = new BFSGrid(width * height);
    // The numbers of its searches start again among these.
    (grid as unknown as { stamp: number }).stamp = 0xffff - 20;
    for (let round = 0; round < 40; round++) {
      const share = random.nextInt(60, 101);
      const open = Array.from(
        { length: width * height },
        () => random.nextInt(0, 100) < share,
      );
      const starts = Array.from({ length: random.nextInt(1, 4) }, (_, i) =>
        random.nextInt(i * 1000, i * 1000 + 1000),
      );
      const far = random.nextInt(0, 4) === 0 ? 7 : 1000;
      const met: [number, number][] = [];
      const found = grid.search(
        width,
        height,
        starts,
        far,
        (node) => open[node],
        (node, dist) => {
          met.push([node, dist]);
          return undefined;
        },
      );
      expect(found).toBeNull();
      expect(met).toEqual(
        plain(width, height, starts, (node) => open[node], far),
      );
    }
    expect((grid as unknown as { stamp: number }).stamp).toBe(21);
  });

  it("doesn't go on from a node the visitor refuses, and stops at the one it takes", () => {
    const grid = new BFSGrid(25);
    const met: number[] = [];
    const found = grid.search(
      5,
      5,
      0,
      100,
      () => true,
      (node, dist) => {
        met.push(node);
        if (node === 24) return dist;
        return node % 5 === 2 && node !== 22 ? null : undefined;
      },
    );
    expect(found).toBe(8);
    expect(met).not.toContain(3);
  });
});

describe("AStar", () => {
  it("finds the same ways when the numbers of its searches start again", () => {
    const random = new PseudoRandom(5);
    const width = 60;
    const height = 40;
    const map = createGameMap({
      width,
      height,
      grid: Array.from({ length: width * height }, () =>
        random.nextInt(0, 100) < 85 ? L : W,
      ),
    });
    const used = new AStar({ adapter: new RailAdapter(map) });
    const last = used as unknown as { met: number };
    // 0xfffd is the last one: ten searches before it, thirty after.
    last.met = 0xfffd - 20;
    let found = 0;
    for (let i = 0; i < 40; i++) {
      const from = random.nextInt(0, width * height);
      const to = random.nextInt(0, width * height);
      const fresh = new AStar({ adapter: new RailAdapter(map) });
      const path = used.findPath(from, to);
      expect(path).toEqual(fresh.findPath(from, to));
      if (path !== null) found++;
    }
    expect(last.met).toBe(59);
    expect(found).toBeGreaterThan(20);
  });
});
