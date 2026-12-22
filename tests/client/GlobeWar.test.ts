import { describe, expect, it } from "vitest";
import {
  GlobeFlights,
  MOST_FLIGHTS,
} from "../../src/client/render/gl/globe/GlobeFlights";
import {
  GlobePowers,
  MOST_POWERS,
  type PowerSource,
} from "../../src/client/render/gl/globe/GlobePowers";
import {
  UT_ATOM_BOMB,
  UT_HYDROGEN_BOMB,
  UT_MIRV_WARHEAD,
  UT_TRADE_SHIP,
  type UnitState,
} from "../../src/client/render/types";

const MAP = { w: 4000, h: 2000 };
const tile = (x: number, y: number) => y * MAP.w + x;

describe("the countries named on the globe", () => {
  interface Country {
    id: number;
    x: number;
    y: number;
    tiles: number;
  }
  const world = (countries: Country[], mine = 0): PowerSource =>
    ({
      names: new Map(
        countries.map((c) => [
          `p${c.id}`,
          { playerID: `p${c.id}`, x: c.x, y: c.y },
        ]),
      ),
      players: new Map(countries.map((c) => [c.id, { tilesOwned: c.tiles }])),
      statics: new Map(
        countries.map((c) => [
          `p${c.id}`,
          { smallID: c.id, displayName: `Country ${c.id}` },
        ]),
      ),
      mine,
    }) as unknown as PowerSource;
  const powers = () => new GlobePowers(MAP.w, MAP.h, () => 3);
  const ids = (p: GlobePowers) =>
    [...p.powers.values()].filter((x) => !x.leaving).map((x) => x.smallID);

  it("are the great ones, and the player's however small", () => {
    const p = powers();
    p.choose(
      world(
        [
          { id: 1, x: 500, y: 1000, tiles: 90_000 },
          { id: 2, x: 2000, y: 1000, tiles: 200 },
          { id: 3, x: 3500, y: 1000, tiles: 150 },
        ],
        3,
      ),
    );
    expect(ids(p)).toEqual([3, 1]);
  });

  it("never stand one over another: the greater stays", () => {
    const p = powers();
    p.choose(
      world([
        { id: 1, x: 1000, y: 1000, tiles: 20_000 },
        { id: 2, x: 1040, y: 1005, tiles: 60_000 },
      ]),
    );
    expect(ids(p)).toEqual([2]);
  });

  it("see their neighbours across the edge of the map", () => {
    const p = powers();
    p.choose(
      world([
        { id: 1, x: 20, y: 1000, tiles: 60_000 },
        { id: 2, x: MAP.w - 20, y: 1000, tiles: 20_000 },
      ]),
    );
    expect(ids(p)).toEqual([1]);
  });

  it("fade away and give their row back", () => {
    const p = powers();
    const many = Array.from({ length: 40 }, (_, i) => ({
      id: i + 1,
      x: 200 + (i % 8) * 480,
      y: 300 + Math.floor(i / 8) * 330,
      tiles: 50_000 - i,
    }));
    p.choose(world(many));
    const rows = [...p.powers.values()].map((x) => x.row);
    expect(new Set(rows).size).toBe(rows.length);
    expect(Math.max(...rows)).toBeLessThan(MOST_POWERS);

    p.choose(world([{ id: 99, x: 2000, y: 1000, tiles: 90_000 }]));
    for (let t = 0; t < 2; t += 0.05) p.move(100 + t);
    expect([...p.powers.keys()]).toEqual([99]);
    expect(p.powers.get(99)!.shown).toBe(1);
  });
});

describe("the missiles seen from space", () => {
  const missile = (
    id: number,
    x: number,
    over: Partial<UnitState> = {},
  ): UnitState =>
    ({
      id,
      unitType: UT_ATOM_BOMB,
      isActive: true,
      pos: tile(x, 1000),
      targetTile: tile(1500, 1000),
      ...over,
    }) as UnitState;
  const seen = (...units: UnitState[]) => new Map(units.map((u) => [u.id, u]));

  it("go forward only, from launch to target", () => {
    const f = new GlobeFlights(MAP.w);
    f.tick(seen(missile(1, 500)), 1);
    expect(f.shown()).toHaveLength(0);
    f.tick(seen(missile(1, 1000)), 1.1);
    expect(f.shown()[0].is).toBeCloseTo(0.5);
    // The curve of the flat map swings back a little: not the arc.
    f.tick(seen(missile(1, 950)), 1.2);
    expect(f.shown()[0].is).toBeCloseTo(0.5);
    expect(GlobeFlights.progress(f.shown()[0], 1.25)).toBeCloseTo(0.5);
  });

  it("leave a trail that dies once they are down", () => {
    const f = new GlobeFlights(MAP.w);
    f.tick(seen(missile(1, 500)), 1);
    f.tick(seen(missile(1, 1480)), 1.1);
    f.tick(seen(), 1.2);
    const [flight] = f.shown();
    expect(GlobeFlights.stopped(flight)).toBe(false);
    expect(GlobeFlights.progress(flight, 1.2)).toBe(1);
    expect(GlobeFlights.left(flight, 1.2)).toBe(1);
    expect(GlobeFlights.left(flight, 2)).toBeLessThan(1);
    f.tick(seen(), 3);
    expect(f.shown()).toHaveLength(0);
  });

  it("stop where they were shot down", () => {
    const f = new GlobeFlights(MAP.w);
    f.tick(seen(missile(1, 500)), 1);
    f.tick(seen(missile(1, 1000)), 1.1);
    expect(GlobeFlights.stopped(f.shown()[0])).toBe(false);
    f.tick(seen(), 1.2);
    const [flight] = f.shown();
    expect(GlobeFlights.stopped(flight)).toBe(true);
    expect(GlobeFlights.progress(flight, 1.5)).toBeCloseTo(0.5);
  });

  it("leave out ships, and keep the heaviest of too many", () => {
    const f = new GlobeFlights(MAP.w);
    const crowd = (x: number) =>
      seen(
        missile(1, x, { unitType: UT_TRADE_SHIP }),
        ...Array.from({ length: MOST_FLIGHTS + 20 }, (_, i) =>
          missile(i + 10, x, { unitType: UT_MIRV_WARHEAD }),
        ),
        missile(500, x, { unitType: UT_HYDROGEN_BOMB }),
      );
    f.tick(crowd(500), 1);
    f.tick(crowd(900), 1.1);
    const shown = f.shown();
    expect(shown).toHaveLength(MOST_FLIGHTS);
    expect(shown[0].id).toBe(500);
    expect(shown.some((x) => x.id === 1)).toBe(false);
  });
});
