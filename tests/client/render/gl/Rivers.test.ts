import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { describe, expect, it } from "vitest";
import {
  banksAcross,
  RIVER_REACH,
} from "../../../../src/client/render/gl/utils/Rivers";

const W = 48;
const H = 40;

/** A land with rivers through it, in all directions, and a wider water. */
function rivers(random: PseudoRandom): Uint8Array {
  const land = new Uint8Array(W * H).fill(1);
  for (let r = 0; r < 4; r++) {
    let x = random.nextInt(0, W);
    let y = random.nextInt(0, H);
    const wide = random.nextInt(1, 5);
    for (let step = 0; step < 60; step++) {
      for (let j = 0; j < wide; j++) {
        for (let i = 0; i < wide; i++) {
          if (x + i < W && y + j < H) land[(y + j) * W + x + i] = 0;
        }
      }
      if (random.chance(2)) x = (x + 1) % W;
      else y = (y + 1) % H;
    }
  }
  return land;
}

/** The rule of border-compute.frag.glsl, for every tile of the map. */
function borders(land: Uint8Array, owner: Uint8Array): Uint8Array {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const water = (x: number, y: number) => inside(x, y) && !land[y * W + x];
  const ownerAt = (x: number, y: number) =>
    inside(x, y) ? owner[y * W + x] : 0;
  const bank = (x: number, y: number, dx: number, dy: number, of: number) => {
    for (let i = 1; i <= RIVER_REACH; i++) {
      const [bx, by] = [x + dx * i, y + dy * i];
      if (!water(bx, by)) return ownerAt(bx, by) === of;
    }
    return false;
  };
  const inland = (x: number, y: number, of: number) =>
    water(x, y) &&
    [
      [1, 0],
      [0, 1],
      [1, 1],
      [1, -1],
    ].some(([dx, dy]) => bank(x, y, dx, dy, of) && bank(x, y, -dx, -dy, of));
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const mine = owner[y * W + x];
      if (mine === 0) continue;
      out[y * W + x] = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const o = ownerAt(x + dx, y + dy);
        return o !== mine && (o !== 0 || !inland(x + dx, y + dy, mine));
      })
        ? 1
        : 0;
    }
  }
  return out;
}

describe("banksAcross", () => {
  it("visits every bank whose border changes with the land across", () => {
    const random = new PseudoRandom(11);
    let across = 0;
    for (let world = 0; world < 6; world++) {
      const land = rivers(random);
      const isLand = (x: number, y: number) =>
        x >= 0 && y >= 0 && x < W && y < H && land[y * W + x] === 1;
      const owner = land.map((l, i) => (l ? 1 + (i % W > 24 ? 1 : 0) : 0));
      let before = borders(land, owner);
      for (let step = 0; step < 60; step++) {
        const x = random.nextInt(0, W);
        const y = random.nextInt(0, H);
        if (!isLand(x, y)) continue;
        owner[y * W + x] = random.nextInt(0, 3);
        const seen = new Set<number>();
        banksAcross(x, y, isLand, (bx, by) => seen.add(by * W + bx));
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          seen.add((y + dy) * W + x + dx);
        }
        const after = borders(land, owner);
        after.forEach((b, i) => {
          if (b === before[i]) return;
          expect(seen.has(i)).toBe(true);
          const far = Math.abs((i % W) - x) + Math.abs(Math.floor(i / W) - y);
          if (far > 1) across++;
        });
        before = after;
      }
    }
    expect(across).toBeGreaterThan(0);
  });

  it("visits nothing on dry land", () => {
    let visits = 0;
    banksAcross(
      5,
      5,
      () => true,
      () => visits++,
    );
    expect(visits).toBe(0);
  });
});
