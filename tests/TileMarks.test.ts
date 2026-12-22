import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { TileMarks } from "@sovnation/engine-lib/game/TileMarks";
import { describe, expect, test } from "vitest";

describe("TileMarks", () => {
  test("keeps the marks set, one by one, on the edges of its words too", () => {
    const marks = new TileMarks(4120 * 2060);
    const tiles = [0, 31, 32, 1023, 1024, 70_000, 4120 * 2060 - 1];
    for (const t of tiles) expect(marks.has(t)).toBe(false);
    for (const t of tiles) marks.set(t, true);
    marks.set(31, true);
    for (const t of tiles) expect(marks.has(t)).toBe(true);
    for (const t of [1, 30, 33, 1022, 1025, 69_999]) {
      expect(marks.has(t)).toBe(false);
    }
    // One of two in the same word: the other stays.
    marks.set(0, false);
    marks.set(0, false);
    marks.set(5, false);
    expect(marks.has(0)).toBe(false);
    expect(marks.has(31)).toBe(true);
    marks.set(31, false);
    expect(marks.has(31)).toBe(false);
    expect(marks.has(32)).toBe(true);
    // The last one gone: as new, and ready for more.
    for (const t of tiles) marks.set(t, false);
    expect(marks).toEqual(new TileMarks(4120 * 2060));
    marks.set(1024, true);
    expect(marks.has(1024)).toBe(true);
    expect(marks.has(0)).toBe(false);
  });
});

describe("where the water changed", () => {
  const map = () => new GameMapImpl(200, 100, new Uint8Array(200 * 100), 0);

  test("is told apart from the rest of the map", () => {
    const m = map();
    const west = () => m.waterVersionIn(0, 0, 40, 99);
    const east = () => m.waterVersionIn(150, 0, 199, 99);
    m.touchWater([m.ref(10, 50)]);
    const before = [west(), east()];
    m.touchWater([m.ref(180, 99)]);
    expect(west()).toBe(before[0]);
    expect(east()).toBeGreaterThan(before[1]);
    expect(east()).toBe(m.waterVersion());
  });

  test("is everywhere when nobody says", () => {
    const m = map();
    m.touchWater([m.ref(10, 50)]);
    m.touchWater();
    expect(m.waterVersionIn(150, 0, 199, 99)).toBe(m.waterVersion());
  });
});
