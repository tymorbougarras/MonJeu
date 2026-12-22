import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  ArmyMarch,
  CROWD_MAX,
  type Gathering,
  type March,
} from "../../src/client/render/gl/passes/ArmyMarch";

const CELL = 8;
const CW = 40;
const ZOOM = 4;

const at = (cx: number, cy: number) => cy * CW + cx;

const gather = (more: Partial<Gathering>): Gathering => ({
  x: 160,
  y: 84,
  over: null,
  share: 0.5,
  land: 4000,
  called: [],
  mine: () => true,
  ...more,
});

/** Every cell of the rows cy, from cx0 to cx1, walking right. */
function eastward(cx0: number, cx1: number, rows: number[]) {
  const roads = new Map<number, March>();
  for (const cy of rows) {
    for (let cx = cx0; cx <= cx1; cx++) {
      roads.set(at(cx, cy), { x: 1, y: 0, v: 1, s: 1 });
    }
  }
  return roads;
}

describe("ArmyMarch: the soldiers key G sets walking", () => {
  let march: ArmyMarch;
  const spots = () =>
    Array.from({ length: march.seen }, (_, i) => ({
      x: march.data[i * 5],
      y: march.data[i * 5 + 1],
      way: march.data[i * 5 + 2],
      shade: march.data[i * 5 + 4],
    }));
  const run = (n: number, roads: Map<number, March>, to: Gathering | null) => {
    for (let i = 0; i < n; i++) march.advance(1, roads, to, ZOOM);
  };

  beforeEach(() => {
    const random = new PseudoRandom(7);
    march = new ArmyMarch(CW, CELL, () => random.next());
  });

  test("they leave where troops are called, as many as that share of the army", () => {
    const to = gather({ called: [at(3, 10), 300, at(5, 10), 100] });
    run(1, new Map(), to);
    const inCell = (cx: number) =>
      spots().filter((s) => Math.floor(s.x / CELL) === cx).length;
    expect(inCell(3) + inCell(5)).toBe(march.seen);
    expect(inCell(3)).toBeGreaterThan(inCell(5) * 1.4);
    // Half an army of 4000 tiles.
    run(20, new Map(), to);
    expect(march.count).toBe(Math.ceil(4000 * 0.16 * 0.5 ** 0.75));
  });

  test("they walk the engine's way, and still know it once the last troops passed", () => {
    // Down a gulf: the straight way is the wrong one.
    const roads = new Map<number, March>();
    for (let cy = 0; cy < 20; cy++) {
      for (let cx = 0; cx < 5; cx++) {
        roads.set(at(cx, cy), { x: 0, y: 1, v: 1, s: 1 });
      }
    }
    const to = gather({ called: [at(2, 2), 1] });
    run(3, roads, to);
    run(12, new Map(), to);
    for (const s of spots()) {
      expect(s.y).toBeGreaterThan(3 * CELL);
      expect(s.x).toBeLessThan(5 * CELL);
    }
  });

  test("nobody walks on the sea: they go around a gulf, and cross a river", () => {
    // The gulf bites into the land from below; a river runs along x = 60.
    const mine = (x: number, y: number) =>
      y < 120 && !(x > 90 && x < 130 && y > 60) && !(x >= 60 && x < 62);
    const to = gather({ called: [at(5, 12), 1], mine });
    let wet = 0;
    let all = 0;
    // As on screen: several looks a tick.
    for (let i = 0; i < 1000; i++) {
      march.advance(0.2, new Map(), to, ZOOM);
      for (const s of spots()) {
        all++;
        if (s.x > 92 && s.x < 128 && s.y > 66) wet++;
      }
    }
    expect(wet).toBeLessThan(all * 0.02);
    const there = spots().filter((s) => Math.hypot(s.x - 160, s.y - 84) < 30);
    expect(there.length).toBeGreaterThan(march.count * 0.9);
  });

  test("they pack around the cursor, on my land only, and the crowd grows", () => {
    const settle = (share: number) => {
      const to = gather({
        share,
        called: [at(4, 10), 1, at(10, 3), 1],
        mine: (x) => x < 164,
      });
      run(200, new Map(), to);
      return spots();
    };
    const wide = (all: { x: number; y: number }[]) =>
      Math.max(...all.map((s) => Math.hypot(s.x - 160, s.y - 84)));
    const few = settle(0.1);
    const many = settle(0.6);
    expect(many.length).toBeGreaterThan(few.length * 3);
    expect(wide(many)).toBeGreaterThan(wide(few) * 1.5);
    expect(wide(many)).toBeLessThan(30);
    for (const s of many) expect(s.x).toBeLessThan(164);
    // Each on a pixel of its own, and it stays there.
    expect(many.length).toBe(march.count);
    run(1, new Map(), gather({ share: 0.6, mine: (x) => x < 164 }));
    expect(spots()).toEqual(many);
  });

  test("a paused game stands still", () => {
    const to = gather({ called: [at(3, 10), 1] });
    run(5, new Map(), to);
    const before = spots();
    march.advance(0, new Map(), to, ZOOM);
    expect(spots()).toEqual(before);
  });

  test("they follow one another in columns", () => {
    // Spread over 24 rows of tiles, all walking right.
    const roads = eastward(0, 39, [...Array(20).keys()]);
    const to = gather({
      x: 319,
      called: [at(1, 9), 1, at(1, 10), 1, at(1, 11), 1],
      share: 1,
      land: 2000,
    });
    run(45, roads, to);
    const rows = new Map<number, number>();
    for (const s of spots()) {
      const y = Math.floor(s.y);
      rows.set(y, (rows.get(y) ?? 0) + 1);
    }
    const most = [...rows.values()].sort((a, b) => b - a).slice(0, 6);
    // Six rows of tiles (a quarter) hold far more than a quarter of them.
    expect(most.reduce((a, b) => a + b, 0)).toBeGreaterThan(march.seen * 0.4);
  });

  test("before a front they pack up against the border, then press on it", () => {
    const front = 164;
    let border = front;
    const to = gather({
      x: front - 0.5,
      over: { x: 250, y: 84, theirs: (x) => x >= 164 },
      called: [at(8, 10), 1],
      mine: (x) => x < border,
    });
    run(150, new Map(), to);
    const all = spots();
    expect(all.length).toBe(march.count);
    for (const s of all) {
      expect(s.x).toBeLessThan(front);
      expect(s.shade).toBeGreaterThan(0);
    }
    // The attack is launched: they strike over the border, no further.
    const struck: number[] = [];
    for (let i = 0; i < 24; i++) {
      run(1, new Map(), null);
      struck.push(...spots().flatMap((s) => (s.x >= front ? [s.x] : [])));
    }
    expect(struck.length).toBeGreaterThan(50);
    expect(Math.max(...struck)).toBeLessThan(front + 3);
    // It moves on: so do they, and only then.
    const reach = () => Math.max(...spots().map((s) => s.x));
    border = front + 20;
    run(12, new Map(), null);
    expect(reach()).toBeGreaterThan(border - 3);
    expect(reach()).toBeLessThan(border + 3);
    // The army at rest takes over in the end.
    run(80, new Map(), null);
    expect(march.count).toBe(0);
  });

  test("G again while they fight: they stay at the front, others gather", () => {
    const to = gather({
      x: 163.5,
      over: { x: 250, y: 84, theirs: (x) => x >= 164 },
      called: [at(18, 10), 1],
      mine: (x) => x < 164,
    });
    run(60, new Map(), to);
    run(4, new Map(), null);
    const fighting = march.count;
    run(6, new Map(), gather({ x: 60, called: [at(7, 10), 1], share: 0.2 }));
    expect(march.count).toBeGreaterThan(fighting);
    const right = spots().filter((s) => s.x > 120).length;
    expect(right).toBeGreaterThan(fighting * 0.8);
  });

  test("let go on my own land they stay there, and melt into the army", () => {
    run(150, new Map(), gather({ called: [at(8, 10), 1] }));
    const all = spots();
    run(15, new Map(), null);
    const rest = spots();
    expect(rest.length).toBeLessThan(all.length);
    expect(rest.length).toBeGreaterThan(0);
    const was = new Set(all.map((s) => `${s.x},${s.y}`));
    for (const s of rest) expect(was.has(`${s.x},${s.y}`)).toBe(true);
    run(25, new Map(), null);
    expect(march.count).toBe(0);
  });

  test("a soldier is whole tiles, never tiny, and they stay few", () => {
    const to = gather({ land: 1e6, share: 1, called: [at(3, 10), 1] });
    for (const zoom of [0.3, 1.2, 4, 20]) {
      for (let i = 0; i < 40; i++) march.advance(1, new Map(), to, zoom);
      expect(march.man * zoom).toBeGreaterThanOrEqual(1.8);
      expect(Number.isInteger(march.man)).toBe(true);
      expect(march.count).toBeLessThanOrEqual(CROWD_MAX);
    }
  });
});
