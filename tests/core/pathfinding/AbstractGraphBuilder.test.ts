import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  type AbstractGraph,
  AbstractGraphBuilder,
} from "@sovnation/engine/pathfinding/algorithms/AbstractGraph";
import { BFSGrid } from "@sovnation/engine/pathfinding/algorithms/BFS.Grid";
import { describe, expect, it } from "vitest";
import { createGameMap, L, W } from "./_fixtures";

const WIDTH = 100;
const HEIGHT = 75;
const SIZE = 16;

/** Seas, islands and channels, drawn at random; no edge of a cluster is spared. */
function seas(random: PseudoRandom, islands = 90): string[] {
  const grid = new Array<string>(WIDTH * HEIGHT).fill(W);
  for (let k = 0; k < islands; k++) {
    const [x0, y0] = [random.nextInt(0, WIDTH), random.nextInt(0, HEIGHT)];
    const [w, h] = [random.nextInt(1, 14), random.nextInt(1, 14)];
    for (let y = y0; y < Math.min(HEIGHT, y0 + h); y++) {
      for (let x = x0; x < Math.min(WIDTH, x0 + w); x++) {
        grid[y * WIDTH + x] = random.nextInt(0, 12) === 0 ? W : L;
      }
    }
  }
  return grid;
}

const mapOf = (grid: string[]) =>
  createGameMap({ width: WIDTH, height: HEIGHT, grid });

/** Everything the routes read of a graph. */
const plain = (graph: AbstractGraph) => ({
  nodes: graph.getAllNodes().map((n) => [n.id, n.tile, n.componentId]),
  clusters: Array.from(
    { length: graph.clustersX * graph.clustersY },
    (_, key) =>
      graph.getCluster(
        key % graph.clustersX,
        Math.floor(key / graph.clustersX),
      ),
  ),
  edges: graph
    .getAllEdges()
    .map((e) => [e.id, e.nodeA, e.nodeB, e.cost, e.clusterX, e.clusterY]),
  ofNode: graph
    .getAllNodes()
    .map((n) => graph.getNodeEdges(n.id).map((e) => e.id)),
});

/** The edges as they are defined: for each cluster, the shortest way between
 *  two of its nodes over its own tiles; of two clusters, the shorter. */
function edgesByHand(map: ReturnType<typeof mapOf>, graph: AbstractGraph) {
  const edges = new Map<string, number[]>();
  const bfs = new BFSGrid(WIDTH * HEIGHT);
  for (let cy = 0; cy < graph.clustersY; cy++) {
    for (let cx = 0; cx < graph.clustersX; cx++) {
      const nodes = graph.getClusterNodes(cx, cy);
      nodes.forEach((from, i) => {
        const after = new Map(nodes.slice(i + 1).map((n) => [n.tile, n]));
        bfs.search(
          WIDTH,
          HEIGHT,
          from.tile,
          SIZE * SIZE,
          (tile) => map.isWater(tile),
          (tile, cost) => {
            const inside =
              Math.floor(map.x(tile) / SIZE) === cx &&
              Math.floor(map.y(tile) / SIZE) === cy;
            const to = after.get(tile);
            if (!inside && to === undefined && tile !== from.tile) return null;
            if (to === undefined) return undefined;
            const [a, b] = [from.id, to.id].sort((p, q) => p - q);
            const known = edges.get(`${a} ${b}`);
            if (known === undefined || cost < known[2]) {
              edges.set(`${a} ${b}`, [a, b, cost, cx, cy]);
            }
            return undefined;
          },
        );
      });
    }
  }
  return [...edges.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}

describe("AbstractGraphBuilder", () => {
  it("links the gateways of a cluster by the shortest way inside it", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const map = mapOf(seas(new PseudoRandom(seed)));
      const graph = new AbstractGraphBuilder(map, SIZE).build();
      expect(graph.edgeCount).toBeGreaterThan(20);
      expect(plain(graph).edges.map(([, ...edge]) => edge)).toEqual(
        edgesByHand(map, graph),
      );
    }
  });

  it("does as well on the open sea, where it doesn't search", () => {
    for (let seed = 1; seed <= 12; seed++) {
      // Few islands: whole clusters of water, beside others that aren't.
      const map = mapOf(seas(new PseudoRandom(seed), seed));
      const graph = new AbstractGraphBuilder(map, SIZE).build();
      expect(graph.edgeCount).toBeGreaterThan(20);
      expect(plain(graph).edges.map(([, ...edge]) => edge)).toEqual(
        edgesByHand(map, graph),
      );
    }
  });

  it("keeps the whole graph where nothing changed", () => {
    const map = mapOf(seas(new PseudoRandom(5)));
    const old = new AbstractGraphBuilder(map, SIZE).build();
    const again = new AbstractGraphBuilder(map, SIZE, old, []).build();
    expect(plain(again)).toEqual(plain(old));
  });

  it("finds the same graph from the one before, whatever changed", () => {
    let kept = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const random = new PseudoRandom(seed);
      const grid = seas(random);
      let old = new AbstractGraphBuilder(mapOf(grid), SIZE).build();
      for (let turn = 0; turn < 4; turn++) {
        // A patch opens or closes, and a few tiles anywhere.
        const changed = new Set<number>();
        const [x0, y0] = [random.nextInt(0, WIDTH), random.nextInt(0, HEIGHT)];
        for (let k = 0; k < 14; k++) {
          const far = k > 11;
          const x = far ? random.nextInt(0, WIDTH) : x0 + random.nextInt(0, 5);
          const y = far ? random.nextInt(0, HEIGHT) : y0 + random.nextInt(0, 5);
          if (x < WIDTH && y < HEIGHT) changed.add(y * WIDTH + x);
        }
        for (const tile of changed) grid[tile] = grid[tile] === W ? L : W;
        const map = mapOf(grid);
        const afresh = new AbstractGraphBuilder(map, SIZE).build();
        const partial = new AbstractGraphBuilder(map, SIZE, old, changed);
        // In one go or in several.
        if (turn % 2 === 0) {
          old = partial.build();
        } else {
          partial.findNodes();
          let times = 1;
          while (!partial.connect(0.3)) times++;
          expect(times).toBe(4);
          old = partial.finish();
        }
        expect(plain(old)).toEqual(plain(afresh));
        kept += old.edgeCount;
      }
    }
    expect(kept).toBeGreaterThan(1000);
  });
});
