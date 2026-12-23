import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import { FLOOD_RANKS, Rivers } from "@sovnation/engine-lib/game/Rivers";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { expect, test } from "vitest";

/** SovNation: what is a river: water with nothing deep within five cells. */
const W = 120;
const H = 90;
const LAND = 0x80;

/** Shallow lakes and rivers, and a few deep seas, on plains and hills. */
function terrain(random: PseudoRandom): Uint8Array {
  const bytes = new Uint8Array(W * H).map(
    () => LAND | (random.nextInt(0, 3) === 0 ? 14 : 2),
  );
  for (let k = 0; k < 14; k++) {
    const deep = k < 3;
    const [x0, y0] = [random.nextInt(0, W), random.nextInt(0, H)];
    const [w, h] = [random.nextInt(1, 30), random.nextInt(1, 4)];
    for (let y = y0; y < Math.min(H, y0 + h); y++) {
      for (let x = x0; x < Math.min(W, x0 + w); x++) {
        bytes[y * W + x] = deep ? 6 : 1;
      }
    }
  }
  return bytes;
}

test("rivers are the water far from anything deep, floods stay by them", () => {
  let found = 0;
  let seas = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const bytes = terrain(new PseudoRandom(seed));
    const map = {
      width: () => W,
      height: () => H,
      terrainByte: (tile: number) => bytes[tile],
    } as unknown as GameMap;
    const rivers = new Rivers(map);
    const [w, h] = [W / 2, H / 2];
    const holds = (cell: number, what: (byte: number) => boolean) => {
      const t = Math.floor(cell / w) * 2 * W + (cell % w) * 2;
      return [t, t + 1, t + W, t + W + 1].some((tile) => what(bytes[tile]));
    };
    const wet = (b: number) => b < LAND;
    const deep = (b: number) => b < LAND && b >= 3;
    for (let cell = 0; cell < w * h; cell++) {
      const [x, y] = [cell % w, Math.floor(cell / w)];
      let sea = false;
      let near = false;
      for (let cy = Math.max(0, y - 5); cy <= Math.min(h - 1, y + 5); cy++) {
        for (let cx = Math.max(0, x - 5); cx <= Math.min(w - 1, x + 5); cx++) {
          sea ||= holds(cy * w + cx, deep);
          near ||= rivers.isRiver(cy * w + cx);
        }
      }
      const river = holds(cell, wet) && !sea;
      expect(rivers.isRiver(cell)).toBe(river);
      if (river) found++;
      if (holds(cell, wet) && sea) seas++;
      expect(rivers.rank(cell)).toBeLessThanOrEqual(FLOOD_RANKS);
      if (rivers.rank(cell) > 0) expect(near).toBe(true);
    }
    // The same from the terrain itself as asked tile by tile.
    const direct = new Rivers(
      Object.assign(Object.create(null), map, { terrain: bytes }) as GameMap,
    );
    for (let cell = 0; cell < w * h; cell++) {
      expect(direct.rank(cell)).toBe(rivers.rank(cell));
    }
  }
  expect(found).toBeGreaterThan(100);
  expect(seas).toBeGreaterThan(20);
});
