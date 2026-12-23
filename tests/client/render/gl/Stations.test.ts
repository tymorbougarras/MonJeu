/**
 * The railway stations: another one at each stage, built the way of its
 * region, its tracks right over the tile the trains stop on.
 */

import { describe, expect, it } from "vitest";
import {
  roofsOf as roofsWith,
  seatOf,
} from "../../../../src/client/render/gl/passes/PlacesPass";
import {
  picture,
  PX,
} from "../../../../src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "../../../../src/client/render/gl/places/PlaceMap";
import {
  type Land,
  type Site,
  State,
  type Thing,
} from "../../../../src/client/render/gl/places/Plan";
import { STYLES } from "../../../../src/client/render/gl/places/Styles";
import { WORKS } from "../../../../src/client/render/gl/places/Works";

const SIZE = 120;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };
/** Rows from the middle of its tracks to the south edge of its plot
 *  (place_rail.py), and its first level. */
const SOUTH = { halt: [11, 1], station: [14, 3], terminus: [18.5, 6] } as const;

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
    const rails = (_x: number, y: number) => y === 60;
    const halt = nameAt(1);
    const none = roofsOf(things(1), rails).map((t) => t.picture.name);
    expect(none).not.toContain(halt);
    for (const level of [3, 6]) {
      const all = things(level).sort((a, b) => a.y - b.y);
      const [roof, ...before] = roofsOf(all, rails);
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

function roofsOf(
  things: readonly Thing[],
  rails: (x: number, y: number) => boolean,
): Thing[] {
  return roofsWith(things, (t) => seatOf(t, rails));
}

describe("what tracks run through", () => {
  const fort = picture(WORKS["Defense Post"].main(1, STYLES[0]));
  const [w, h] = [fort.at[2], fort.at[3]];
  /** Its south edge at the end of row 60, unless told otherwise. */
  const at = (x: number, row = 60, more: Partial<Thing> = {}) =>
    ({
      ...{ picture: fort, x: x * PX, y: (row + 1) * PX, seed: 1, style: 0 },
      ...{ least: 0, afloat: 0, state: State.Well, born: 0, gone: 0 },
      ...more,
    }) as Thing;
  const along = (row: number) => (_x: number, y: number) => y === row;
  const rows = Math.floor(h / PX);

  it("is drawn over the trains, as is what they pass behind", () => {
    const thing = at(50);
    for (const row of [60 - rows + 2, 59]) {
      expect(roofsOf([thing], along(row))).toEqual([thing]);
    }
    // Past it to the north, or before it.
    expect(roofsOf([thing], along(60 - rows - 1))).toEqual([]);
    expect(roofsOf([thing], along(61))).toEqual([]);
  });

  it("stays under what stands before it", () => {
    const step = Math.max(1, Math.floor(h / PX / 2));
    // Each before the other, the first one alone over the tracks; and one far
    // to the side.
    const things = [0, 1, 2].map((i) => at(50, 60 + i * step));
    const aside = at(50 + (3 * w) / PX, 60 + step);
    const all = [things[0], things[1], aside, things[2]];
    expect(roofsOf(all, along(60 - rows + 2))).toEqual(things);
  });

  it("hides whatever it covers, in the thick of a city too", () => {
    // Forts all over, on rows that leave a few of them clear of the tracks.
    const all = Array.from({ length: 240 }, (_, i) =>
      at(((i * 37) % 97) + 0.5 * (i % 2), 40 + Math.floor(i / 6)),
    );
    const got = new Set(roofsOf(all, along(61)));
    expect(got.size).toBeGreaterThan(20);
    expect(got.size).toBeLessThan(all.length);
    // One at a time against all those before it.
    const want: Thing[] = [];
    for (const t of all) {
      const { area: a, tracks } = seatOf(t, along(61));
      const over = want.some((r) => {
        const b = seatOf(r, along(61)).area;
        return (
          a.x < b.x + b.w &&
          b.x < a.x + a.w &&
          a.y < b.y + b.h &&
          b.y < a.y + a.h
        );
      });
      if (tracks || over) want.push(t);
    }
    expect([...got]).toEqual(want);
  });

  it("hides what stands on a ground that is drawn before all the rest", () => {
    // Its south edge is far below others that come after it.
    const deep = 4 * h;
    const ground = at(50, 60 + 3 * Math.ceil(h / PX), { behind: deep });
    const others = [0, 1, 2].map((i) => at(90, 60 + i));
    const on = at(50, ground.y / PX - 1);
    const rails = (x: number, y: number) =>
      (x < 60 && y === ground.y / PX - 2) || (x > 60 && y === 59);
    const roofs = roofsOf([ground, ...others, on], rails);
    expect(roofs).toEqual([ground, ...others, on]);
    // The same where the tracks only run behind the others.
    expect(
      roofsOf([ground, ...others, on], (x, y) => x > 60 && y === 59),
    ).toEqual(others);
  });

  it("is not what wanders about, or floats", () => {
    const beast = at(50, 60, { roam: 1 });
    const boat = at(50, 60, { boat: true });
    expect(roofsOf([beast, boat], along(59))).toEqual([]);
  });
});
