import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  COASTAL_STRIP_WIDTH,
  CoastalStrip,
  surveyCoast,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  GUN_BUOY,
  GUN_EDGE,
  GUN_RING,
  GUN_SHORE,
  GUN_SIDE_SHIFT,
  GUN_SQUARE,
  GunSide,
  type GunSquare,
  GunWaters,
} from "../../../../src/client/render/frame/derive/GunWaters";

/** A map with the sea north of y 100: country 1 holds the shore west of x
 *  150, country 2 the rest. */
const W = 300;
const map = {
  width: () => W,
  height: () => 200,
  ref: (x: number, y: number) => y * W + x,
  x: (t: TileRef) => t % W,
  y: (t: TileRef) => Math.floor(t / W),
  isValidCoord: (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < 200,
  isWater: (t: TileRef) => t < 100 * W,
  isShore: (t: TileRef) => Math.floor(t / W) === 100,
  ownerID: (t: TileRef) => (t % W < 150 ? 1 : 2),
} as unknown as GameMap;

const strip = (x: number, owner: number, range = 40) =>
  new CoastalStrip(map, surveyCoast(map, map.ref(x, 100), range), owner);

/** The byte of a tile, from the squares told so far. */
function reader() {
  const squares = new Map<string, GunSquare>();
  return {
    take(changed: readonly GunSquare[]) {
      for (const s of changed) squares.set(`${s.x},${s.y}`, s);
    },
    at(x: number, y: number) {
      const s = squares.get(
        `${Math.floor(x / GUN_SQUARE)},${Math.floor(y / GUN_SQUARE)}`,
      );
      return s?.tiles?.[(y % GUN_SQUARE) * GUN_SQUARE + (x % GUN_SQUARE)] ?? 0;
    },
  };
}

describe("GunWaters", () => {
  it("holds the very tiles the guns hold, across squares", () => {
    const waters = new GunWaters(map);
    const seen = reader();
    const zone = strip(100, 1);
    seen.take(waters.set([{ id: 1, side: GunSide.Hostile, strip: zone }]));
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < W; x++) {
        const byte = seen.at(x, y);
        expect(byte & GUN_RING).toBe(zone.ringAt(x, y));
        if (byte !== 0) expect((byte >> GUN_SIDE_SHIFT) & 3).toBe(1);
      }
    }
  });

  it("marks the outer edge, and no edge where two strips meet", () => {
    const waters = new GunWaters(map);
    const seen = reader();
    seen.take(
      waters.set([
        { id: 1, side: GunSide.Mine, strip: strip(110, 1) },
        { id: 2, side: GunSide.Hostile, strip: strip(190, 2) },
      ]),
    );
    const outer = 100 - COASTAL_STRIP_WIDTH;
    const edge = (x: number, y: number) => (seen.at(x, y) & GUN_EDGE) !== 0;
    for (let x = 72; x < 228; x++) {
      expect(edge(x, outer)).toBe(true);
      for (let y = outer + 1; y < 100; y++) expect(edge(x, y)).toBe(false);
    }
    // Where both reach, the guns that fire on me are the ones told.
    expect(seen.at(148, 99) >> GUN_SIDE_SHIFT).toBe(GunSide.Hostile);
    expect(seen.at(140, 99) >> GUN_SIDE_SHIFT).toBe(GunSide.Mine);
  });

  it("moors buoys along the edge, far apart and unevenly", () => {
    const waters = new GunWaters(map);
    const seen = reader();
    seen.take(
      waters.set([{ id: 1, side: GunSide.Mine, strip: strip(75, 1, 70) }]),
    );
    const outer = 100 - COASTAL_STRIP_WIDTH;
    const buoys: number[] = [];
    for (let y = 0; y < 200; y++) {
      for (let x = 0; x < W; x++) {
        const byte = seen.at(x, y);
        if ((byte & GUN_BUOY) === 0) continue;
        expect(byte & GUN_EDGE).not.toBe(0);
        if (y === outer) buoys.push(x);
      }
    }
    const gaps = buoys.slice(1).map((x, i) => x - buoys[i]);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3);
    const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
    expect(mean).toBeGreaterThan(3.5);
    expect(mean).toBeLessThan(7);
    expect(new Set(gaps).size).toBeGreaterThan(2);
  });

  it("tells only the squares that change", () => {
    const waters = new GunWaters(map);
    const west = { id: 1, side: GunSide.Mine, strip: strip(60, 1, 20) };
    const east = { id: 2, side: GunSide.Hostile, strip: strip(240, 2, 20) };
    expect(waters.set([west, east]).length).toBeGreaterThan(1);
    expect(waters.set([west, east])).toEqual([]);
    // Another battery on the same coast says nothing new, but may be looked
    // at again; the far coast isn't.
    const told = waters.set([west, { ...east, side: GunSide.Quiet }]);
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((s) => s.x * GUN_SQUARE > 150)).toBe(true);
    const gone = waters.set([west]);
    expect(gone.every((s) => s.tiles === null)).toBe(true);
    expect(waters.all().every((s) => s.x * GUN_SQUARE < 150)).toBe(true);
  });

  it("tells the few squares where a coast changed hands, and tells them right", () => {
    let front = 150;
    const war = {
      ...map,
      ownerID: (t: TileRef) => (t % W < front ? 1 : 2),
    } as unknown as GameMap;
    const survey = surveyCoast(war, war.ref(110, 100), 70);
    const held = () => [
      { id: 1, side: GunSide.Mine, strip: new CoastalStrip(war, survey, 1) },
    ];
    const waters = new GunWaters(war);
    const seen = reader();
    seen.take(waters.set(held()));
    for (front = 149; front > 100; front -= 7) {
      const told = waters.set(held());
      expect(told.length).toBeLessThanOrEqual(4);
      seen.take(told);
      const fresh = reader();
      fresh.take(new GunWaters(war).set(held()));
      for (let y = 90; y < 102; y++) {
        for (let x = 30; x < 190; x++) {
          expect(seen.at(x, y)).toBe(fresh.at(x, y));
        }
      }
    }
  });

  it("lights the shore when asked to", () => {
    const waters = new GunWaters(map);
    const seen = reader();
    const zone = strip(100, 1);
    seen.take(
      waters.set([{ id: 1, side: GunSide.Mine, strip: zone, shore: true }]),
    );
    expect(seen.at(100, 100) & GUN_RING).toBe(GUN_SHORE);
    expect(seen.at(141, 100)).toBe(0);
    expect(seen.at(100, 99) & GUN_RING).toBe(1);
    expect(seen.at(100, 101)).toBe(0);
  });
});
