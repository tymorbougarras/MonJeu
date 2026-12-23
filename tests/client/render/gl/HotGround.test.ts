import { describe, expect, it } from "vitest";
import {
  HOT_SQUARE,
  HotGround,
  hotInView,
} from "../../../../src/client/render/gl/utils/HotGround";

const W = HOT_SQUARE * 10 + 20;
const H = HOT_SQUARE * 6;
const S = HOT_SQUARE;

describe("HotGround", () => {
  it("keeps to the squares that a bomb touched, each covered once", () => {
    const hot = new HotGround(W, H);
    expect(hot.isCold).toBe(true);
    for (let y = S; y < 3 * S; y += 7) {
      for (let x = 2 * S; x < 5 * S; x += 7) hot.touch(x, y);
    }
    hot.touch(W - 1, H - 1);
    expect(hot.rects()).toEqual([
      { x: 2 * S, y: S, w: 3 * S, h: 2 * S },
      { x: 10 * S, y: 5 * S, w: 20, h: S },
    ]);
    // A corner more: still no tile twice, or what is added up would be double.
    hot.touch(2 * S, 3 * S);
    const area = hot.rects().reduce((sum, r) => sum + r.w * r.h, 0);
    expect(area).toBe(7 * S * S + 20 * S);
  });

  it("lets a square go once all of it is cold, in both pictures", () => {
    const hot = new HotGround(W, H);
    hot.touch(5, 5);
    // The pass that sees the bomb only sets the heat: 255 left from there.
    hot.cool(100);
    for (let i = 0; i < 3; i++) {
      expect(hot.isCold).toBe(false);
      hot.cool(100);
    }
    hot.touch(3 * S, 5);
    expect(hot.rects()).toHaveLength(2);
    hot.cool(100);
    expect(hot.rects()).toEqual([{ x: 3 * S, y: 0, w: S, h: S }]);
  });

  describe("in view", () => {
    const picture = { w: Math.floor(W / 8), h: H / 8, scale: 8, reach: 3 };
    /** A camera with tile (x, y) at the top left, `zoom` pixels a tile. */
    const camera = (x: number, y: number, zoom: number) =>
      new Float32Array([
        (2 * zoom) / 800,
        0,
        0,
        0,
        (-2 * zoom) / 400,
        0,
        (-2 * zoom * x) / 800 - 1,
        (2 * zoom * y) / 400 + 1,
        1,
      ]);
    const hot = new HotGround(W, H);
    hot.touch(4 * S + 1, 2 * S + 1);

    it("is nothing where the ground is cold", () => {
      expect(hotInView(hot, picture, camera(6 * S, 0, 4), 800, 400)).toBeNull();
    });

    it("holds all the hot ground and what it shines on", () => {
      const at = camera(4 * S - 50, 2 * S - 40, 2);
      const seen = hotInView(hot, picture, at, 800, 400)!;
      expect(seen.parts).toEqual([
        { x: (4 * S) / 8 - 3, y: (2 * S) / 8 - 3, w: 14, h: 14 },
      ]);
      const { x, y, w, h } = seen.screen;
      // 50 tiles from the left at 2 pixels each, less three pixels of 8 tiles.
      expect(x).toBeGreaterThanOrEqual(48);
      expect(x).toBeLessThanOrEqual(60);
      expect(x + w).toBeGreaterThanOrEqual(100 + 2 * S + 48);
      // Rows are counted from the bottom.
      expect(400 - (y + h)).toBeLessThanOrEqual(80 - 48);
      expect(400 - y).toBeGreaterThanOrEqual(80 + 2 * S + 48);
    });
  });
});
