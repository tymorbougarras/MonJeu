import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  ArmyMarch,
  type March,
  type Ranks,
} from "../../src/client/render/gl/passes/ArmyMarch";

const CELL = 8;
const CW = 40;
const ZOOM = 4;

const nowhere: Ranks = { x: 0, y: 0, share: 0, mine: () => true };
const at = (cx: number, cy: number) => cy * CW + cx;
const road = (x: number, y: number, v = 1): March => ({ x, y, v, s: 1 });

/** Every cell of the rows cy, from cx0 to cx1, walking right. */
function eastward(cx0: number, cx1: number, rows: number[]) {
  const roads = new Map<number, March>();
  for (const cy of rows) {
    for (let cx = cx0; cx <= cx1; cx++) roads.set(at(cx, cy), road(1, 0));
  }
  return roads;
}

describe("ArmyMarch: the companies key G sets walking", () => {
  let march: ArmyMarch;
  const spots = () =>
    Array.from({ length: march.count }, (_, i) => ({
      x: march.data[i * 6],
      y: march.data[i * 6 + 1],
      hx: march.data[i * 6 + 2],
      men: march.data[i * 6 + 4],
    }));

  beforeEach(() => {
    const random = new PseudoRandom(7);
    march = new ArmyMarch(CW, CELL, () => random.next());
  });

  test("they fall in where troops set off, and walk their way", () => {
    const roads = eastward(2, 20, [5, 6]);
    march.advance(1, roads, nowhere, true, ZOOM);
    expect(march.count).toBeGreaterThan(0);
    for (const s of spots()) {
      expect(
        roads.has(at(Math.floor(s.x / CELL), Math.floor(s.y / CELL))),
      ).toBe(true);
      // One man after the other.
      expect(s.men).toBeLessThan(1);
    }
    const mean = () => spots().reduce((a, s) => a + s.x, 0) / march.count;
    const n = march.count;
    for (let i = 0; i < 4; i++) march.advance(1, roads, nowhere, true, ZOOM);
    expect(march.count).toBeGreaterThanOrEqual(n);
    const before = mean();
    // Nobody new: only the walk is left to see.
    for (let i = 0; i < 10; i++) march.advance(1, roads, nowhere, true, 0.01);
    expect(mean()).toBeGreaterThan(before);
    for (const s of spots()) expect(s.hx).toBeGreaterThan(0.9);
  });

  test("a paused game stands still", () => {
    const roads = eastward(2, 20, [5]);
    for (let i = 0; i < 5; i++) march.advance(1, roads, nowhere, true, ZOOM);
    const before = spots();
    march.advance(0, roads, nowhere, true, ZOOM);
    expect(spots()).toEqual(before);
  });

  test("they stand in ranks around the cursor, more of them the more G holds, on my land only", () => {
    const roads = eastward(0, 39, [9, 10, 11]);
    const ranks = (share: number): Ranks => ({
      x: 160,
      y: 84,
      share,
      mine: (x) => x < 164,
    });
    const settle = (share: number) => {
      for (let i = 0; i < 300; i++) {
        march.advance(1, roads, ranks(share), true, ZOOM);
      }
      // Whoever still walks is out of the way: nobody comes any more.
      for (let i = 0; i < 320; i++) {
        march.advance(1, new Map(), ranks(share), true, ZOOM);
      }
      return spots();
    };
    const few = settle(0.1);
    expect(few.length).toBeGreaterThan(3);
    const many = settle(0.6);
    expect(many.length).toBeGreaterThan(few.length * 3);
    for (const s of many) expect(s.x).toBeLessThan(164 + 1);
    // Each has its own place, and stays there.
    const places = new Set(
      many.map((s) => `${s.x.toFixed(0)},${s.y.toFixed(0)}`),
    );
    expect(places.size).toBeGreaterThan(many.length * 0.95);
    march.advance(1, new Map(), ranks(0.6), true, ZOOM);
    expect(spots()).toEqual(many);
  });

  test("let go, the ranks break up, and the companies are gone in the end", () => {
    const roads = eastward(0, 39, [10]);
    const ranks: Ranks = { x: 160, y: 84, share: 0.5, mine: () => true };
    for (let i = 0; i < 100; i++) march.advance(1, roads, ranks, true, ZOOM);
    expect(march.count).toBeGreaterThan(20);
    for (let i = 0; i < 40; i++) {
      march.advance(1, new Map(), nowhere, false, ZOOM);
    }
    expect(march.count).toBe(0);
  });

  test("on the road they make room for one another", () => {
    // Everyone is sent to the same spot, and stays there.
    const roads = new Map<number, March>();
    for (let cy = 0; cy < 20; cy++) {
      for (let cx = 0; cx < 20; cx++) {
        const x = 10 - cx;
        const y = 10 - cy;
        const long = Math.hypot(x, y);
        if (long > 1) roads.set(at(cx, cy), road(x / long, y / long));
      }
    }
    for (let i = 0; i < 150; i++) march.advance(1, roads, nowhere, true, ZOOM);
    const all = spots();
    let close = 0;
    for (let i = 0; i < all.length; i++) {
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
        if (d < march.man * 2) close++;
      }
    }
    expect(all.length).toBeGreaterThan(50);
    expect(close).toBeLessThan(all.length * 0.2);
  });

  test("a soldier is never smaller than a few pixels, and they stay few", () => {
    const roads = eastward(0, 39, [...Array(40).keys()]);
    for (const [zoom, dpr] of [
      [0.3, 1],
      [0.3, 2],
      [4, 2],
      [20, 1],
    ]) {
      for (let i = 0; i < 40; i++) {
        march.advance(1, roads, nowhere, true, zoom, dpr);
      }
      expect(march.man * zoom).toBeGreaterThanOrEqual(3 * dpr - 1e-9);
      expect(march.man * zoom).toBeCloseTo(Math.round(march.man * zoom), 6);
      expect(march.count).toBeLessThanOrEqual(284);
    }
  });
});
