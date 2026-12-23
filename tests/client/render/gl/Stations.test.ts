/**
 * The railway stations: another one at each stage, built the way of its
 * region, its tracks right over the tile the trains stop on.
 */

import { describe, expect, it } from "vitest";
import { roofsOf } from "../../../../src/client/render/gl/passes/PlacesPass";
import {
  picture,
  PX,
} from "../../../../src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "../../../../src/client/render/gl/places/PlaceMap";
import type { Land, Site } from "../../../../src/client/render/gl/places/Plan";
import { STYLES } from "../../../../src/client/render/gl/places/Styles";
import { WORKS } from "../../../../src/client/render/gl/places/Works";

const SIZE = 120;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };
/** Rows from the middle of its tracks to the south edge of its plot
 *  (place_rail.py), and its first level. */
const SOUTH = { halt: [9, 1], station: [14, 3], terminus: [18.5, 6] } as const;

const nameAt = (level: number, style = STYLES[0]) =>
  WORKS.Factory.main(level, style);

/** A station in the middle of a plain, its railway from west to east. */
function plain(rails = true) {
  const land: Land = {
    ownerAt: () => 1,
    isLand: () => true,
    taken: (_x: number, y: number) => rails && y === 60,
    styleAt: () => 0,
    heightAt: () => 4,
  };
  let time = 0;
  const map = new PlaceMap(land, SIZE, SIZE, () => time);
  const things = (level: number) => {
    const site: Site = {
      ...{ id: 1, type: "Factory", level, x: 60, y: 60, owner: 1 },
      ...{ rising: false, off: false },
    };
    time += 10;
    map.update(new Map([[1, site]]));
    map.work(EVERYWHERE, 1, Infinity);
    return [...map.inside(EVERYWHERE)]
      .flatMap(([, s]) => s.things)
      .filter((t) => t.gone === 0);
  };
  return things;
}

describe("a railway station", () => {
  it("is another one at levels 1, 3 and 6, in every region", () => {
    const families = new Set<string>();
    for (const style of STYLES) {
      const names = [1, 2, 3, 5, 6, 9].map((l) => nameAt(l, style));
      expect(new Set(names).size).toBe(3);
      expect([names[1], names[3], names[5]]).toEqual([
        names[0],
        names[2],
        names[4],
      ]);
      // Each takes more ground than the one before.
      const wide = names.map((n) => picture(n).plot[0]);
      expect(wide[2]).toBeGreaterThan(wide[0]);
      expect(wide[4]).toBeGreaterThan(wide[2]);
      families.add(style.rail);
    }
    expect(families.size).toBe(6);
  });

  it("has its tracks over the tile its trains stop on, as it grows", () => {
    const things = plain();
    for (const [rows, level] of Object.values(SOUTH)) {
      const name = nameAt(level);
      const [hall] = things(level).filter((t) => t.picture.name === name);
      expect(hall.x).toBe(60.5 * PX);
      expect(Math.abs(hall.y - rows - 60.5 * PX)).toBeLessThanOrEqual(0.5);
    }
  });

  it("stands alone on its ground, whatever stood there before", () => {
    const things = plain();
    things(1);
    const all = things(6);
    const hall = all.find((t) => t.picture.name === nameAt(6))!;
    const [w, d] = hall.picture.plot;
    for (const t of all) {
      if (t === hall) continue;
      const apart =
        Math.abs(t.x - hall.x) * 2 >= w + t.picture.plot[0] ||
        t.y <= hall.y - d ||
        t.y - t.picture.plot[1] >= hall.y;
      expect(apart, t.picture.name).toBe(true);
    }
  });

  it("has a roof over its trains, but not over what stands before it", () => {
    const things = plain();
    expect(roofsOf(things(1))).toEqual([]);
    for (const level of [3, 6]) {
      const all = things(level).sort((a, b) => a.y - b.y);
      const [roof, ...before] = roofsOf(all);
      expect(roof.picture.name).toBe(nameAt(level));
      for (const t of before) expect(t.y).toBeGreaterThanOrEqual(roof.y);
    }
  });

  it("is where its tile is, as the shader finds it", () => {
    const things = plain();
    for (const level of [1, 3, 6]) {
      const [hall] = things(level).filter((t) => t.station);
      const row = hall.y - (hall.picture.plot[1] - 12);
      expect(Math.floor(row / PX)).toBe(60);
    }
  });
});
