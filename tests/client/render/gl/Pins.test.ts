import { HANG } from "src/client/render/gl/places/Pins";
import { PX } from "src/client/render/gl/places/PlaceAtlas";
import { PlaceMap } from "src/client/render/gl/places/PlaceMap";
import {
  type Land,
  overlap,
  type Rect,
  type Site,
  spotOf,
  type Thing,
} from "src/client/render/gl/places/Plan";
import { STYLES } from "src/client/render/gl/places/Styles";
import { WORKS } from "src/client/render/gl/places/Works";
import { describe, expect, it } from "vitest";

const SIZE = 240;
const EVERYWHERE = { minX: 0, minY: 0, maxX: SIZE, maxY: SIZE };

/** One country, sea to the south. */
const LAND: Land = {
  ownerAt: (_x, y) => (y < 160 ? 1 : 0),
  isLand: (x, y) => x >= 0 && y >= 0 && x < SIZE && y < 160,
  taken: () => false,
  styleAt: () => 0,
  heightAt: () => 4,
};

function site(id: number, of: Partial<Site> = {}): Site {
  return {
    id,
    type: "City",
    level: 1,
    x: 100,
    y: 100,
    owner: 1,
    rising: false,
    off: false,
    ...of,
  };
}

function mapOf(...sites: Site[]): PlaceMap {
  const map = new PlaceMap(LAND, SIZE, SIZE, () => 0);
  shows(map, ...sites);
  return map;
}

function shows(map: PlaceMap, ...sites: Site[]): void {
  map.update(new Map(sites.map((s) => [s.id, s])));
  // A few icons a frame.
  for (let i = 0; i < 60; i++) map.work(EVERYWHERE, 1, Infinity);
}

const TREES = new Set(STYLES.flatMap((s) => s.trees));

/** Every picture on the map but trees. */
function pictures(map: PlaceMap): { name: string; rect: Rect }[] {
  const seen = (t: Thing) => t.gone === 0 && !TREES.has(t.picture.name);
  return [...map.inside(EVERYWHERE)]
    .flatMap(([, s]) => s.things.filter(seen))
    .map(({ picture: p, x, y }) => ({
      name: p.name,
      rect: {
        x: x - p.plot[0] / 2,
        y: y - p.foot[1],
        w: p.plot[0],
        h: p.foot[1],
      },
    }));
}

/** What an icon 14 pixels wide takes of the map at a zoom. */
function iconOf(map: PlaceMap, { id, x, y }: Site, zoom: number): Rect {
  const hang = map.pins.get(id);
  const w = (14 / zoom) * PX;
  const top = (y + 0.5 + hang.y) * PX;
  return {
    x: (x + 0.5 + hang.x) * PX - w / 2,
    y: hang.y < 0 ? top - w : top,
    w,
    h: w,
  };
}

/** What the icons cover, or cover of each other. */
function covered(map: PlaceMap, sites: Site[], zoom: number): string[] {
  const all = pictures(map);
  return sites.flatMap((s, i) => {
    const icon = iconOf(map, s, zoom);
    const mine = `${s.type} ${s.level} at ${zoom}`;
    return [
      ...all
        .filter(({ rect }) => overlap(rect, icon))
        .map(({ name }) => `${mine} over ${name}`),
      ...sites
        .slice(i + 1)
        .filter((o) => overlap(iconOf(map, o, zoom), icon))
        .map((o) => `${mine} over the icon of ${o.type}`),
    ];
  });
}

describe("the icon of a building", () => {
  it("hangs right under it when nothing else is there", () => {
    const post = site(1, { type: "Defense Post", rising: true });
    expect(mapOf(post).pins.get(1)).toEqual(HANG);
  });

  it("covers nothing of what it is the icon of, at any stage", () => {
    for (const type of ["City", ...Object.keys(WORKS)]) {
      for (const level of [1, 3, 6, 12]) {
        for (const y of [100, 157]) {
          const s = site(1, { type, level, y });
          const map = mapOf(s);
          expect(covered(map, [s], 2.5)).toEqual([]);
          expect(covered(map, [s], 6)).toEqual([]);
        }
      }
    }
  });

  it("is always on the same side of a building alone", () => {
    for (const type of ["City", ...Object.keys(WORKS)]) {
      for (const level of [1, 3, 6, 12]) {
        const map = mapOf(site(1, { type, level }));
        expect(map.pins.get(1).y).toBeGreaterThan(0);
      }
    }
  });

  it("moves off as its city grows", () => {
    const map = mapOf(site(1));
    const small = map.pins.get(1);
    const before = map.pins.version;
    shows(map, site(1, { level: 12 }));
    expect(map.pins.get(1).y).toBeGreaterThan(small.y);
    expect(map.pins.version).toBeGreaterThan(before);
  });

  it("covers nothing of its neighbours, nor their icons", () => {
    const sites = [
      site(1, { level: 6 }),
      site(2, { x: 107, y: 103, level: 3 }),
      site(3, { x: 99, y: 109, type: "Farm" }),
      site(4, { x: 90, y: 101, type: "Airport", level: 3 }),
      site(5, { x: 100, y: 90, type: "Factory" }),
    ];
    const map = mapOf(...sites);
    expect(covered(map, sites, 4)).toEqual([]);
    for (const s of sites) {
      const { x, y } = map.pins.get(s.id);
      expect(Math.hypot(x, y)).toBeLessThan(20);
    }
  });

  it("makes way for what is built there later", () => {
    const farm = site(1, { type: "Farm" });
    const map = mapOf(farm);
    const { y } = map.pins.get(1);
    const city = site(2, { y: Math.round(farm.y + y + 4), level: 3 });
    shows(map, farm, city);
    expect(covered(map, [farm, city], 4)).toEqual([]);
  });

  it("follows a building that stands a step inland", () => {
    const port = site(1, { type: "Port", y: 159 });
    const spot = spotOf(LAND, port);
    const { x } = mapOf(port).pins.get(1);
    expect((port.x + 0.5 + x) * PX).toBeCloseTo(spot.x, 3);
  });

  it("leaves the water to the ships of a port", () => {
    // The sea is to the south, the land to the north of it.
    const port = site(1, { type: "Port", y: 158 });
    const map = mapOf(port);
    expect(map.pins.get(1).y).toBeLessThan(0);
    expect(covered(map, [port], 4)).toEqual([]);
    // Inland, or for a building without ships, under it as ever.
    expect(mapOf(site(1, { type: "Port" })).pins.get(1).y).toBeGreaterThan(0);
  });

  it("is forgotten with it", () => {
    const map = mapOf(site(1, { level: 6 }));
    shows(map);
    expect(map.pins.get(1)).toEqual(HANG);
  });
});
