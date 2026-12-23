import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { borderCluster } from "@sovnation/engine/execution/utils/BorderCluster";

/** The pieces of a border, against the plainest walk of it. */
const BORDER = 7;
const TAKEN = 8;

function walked(map: GameMapImpl, border: Set<TileRef>, start: TileRef) {
  const cluster = [start];
  const stack = [start];
  border.delete(start);
  const around: TileRef[] = [];
  while (stack.length > 0) {
    const n = map.neighbors8(stack.pop()!, around);
    for (const tile of around.slice(0, n)) {
      if (!border.delete(tile)) continue;
      cluster.push(tile);
      stack.push(tile);
    }
  }
  const xs = cluster.map((tile) => map.x(tile));
  const ys = cluster.map((tile) => map.y(tile));
  return {
    cluster,
    box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
  };
}

test("the same tiles in the same order, with their box", () => {
  const random = new PseudoRandom(11);
  for (let round = 0; round < 400; round++) {
    const w = random.nextInt(1, 20);
    const h = random.nextInt(1, 20);
    const map = new GameMapImpl(w, h, new Uint8Array(w * h).fill(0x80), w * h);
    const share = random.nextInt(5, 90);
    const stamps = new Uint16Array(w * h);
    const border = new Set<TileRef>();
    map.forEachTile((tile) => {
      if (random.nextInt(0, 100) >= share) return;
      stamps[tile] = BORDER;
      border.add(tile);
    });
    const stack: TileRef[] = [];
    for (const start of [...border]) {
      if (!border.has(start)) continue;
      const boxes = new Int32Array(12);
      const cluster = borderCluster(
        map,
        start,
        stamps,
        BORDER,
        TAKEN,
        stack,
        boxes,
        4,
      );
      const wanted = walked(map, border, start);
      expect(cluster).toEqual(wanted.cluster);
      expect([...boxes]).toEqual([0, 0, 0, 0, ...wanted.box, 0, 0, 0, 0]);
      expect(cluster.every((tile) => stamps[tile] === TAKEN)).toBe(true);
    }
  }
});
