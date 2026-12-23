import { describe, expect, it } from "vitest";
import {
  Convoys,
  convoyTo,
  type Ground,
  HIRED,
} from "../../../../src/client/render/gl/influence/convoy";
import {
  type InfluenceVisual,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
} from "../../../../src/client/render/types";

const W = 400;

/** Country 7 holds the land from row 100 down, 3 what is left of column 200
 *  above it; the rest above is the sea. */
const coast: Ground = {
  isLand: (x, y) => y >= 100 || x < 200,
  ownerAt: (x, y) => (y >= 100 ? 7 : x < 200 ? 3 : 0),
};

/** The same with a lake of ten tiles instead of the sea. */
const inland: Ground = {
  isLand: (_, y) => y >= 100 || y < 90,
  ownerAt: (x, y) => (y >= 100 ? 7 : 3),
};

const visual = (over: Partial<InfluenceVisual> = {}): InfluenceVisual => ({
  id: 4,
  kind: "mercenaries",
  target: 7,
  startTick: 1000,
  endTick: 2300,
  endedTick: null,
  broken: false,
  tile: 100 * W + 300,
  tiles: null,
  other: 0,
  progress: 1,
  pot: 0,
  yours: false,
  ...over,
});

describe("how hired soldiers come", () => {
  it("in boats, over the open sea, each to the water's edge", () => {
    const { by, ways } = convoyTo(coast, 300, 100, 7);
    expect(by).toBe("sea");
    expect(ways.length).toBeGreaterThanOrEqual(3);
    for (const w of ways) {
      for (let s = 0; s <= 1; s += 0.05) {
        const x = Math.round(w.fromX + (w.toX - w.fromX) * s);
        const y = Math.round(w.fromY + (w.toY - w.fromY) * s);
        expect(coast.isLand(x, y)).toBe(false);
      }
      expect(Math.hypot(w.toX - 300, w.toY - 100)).toBeLessThan(12);
      expect(w.lands).toBeLessThanOrEqual(100);
    }
    // One after the other, not in line.
    expect(new Set(ways.map((w) => w.lands)).size).toBe(ways.length);
  });

  it("in planes over a frozen sea, near the coast or further out", () => {
    const ice = (y0: number) => ({
      ...coast,
      iceNow: () => (_: number, y: number) => y > y0,
    });
    expect(convoyTo(ice(0), 300, 100, 7).by).toBe("air");
    // Open off the shore, frozen before it is out at sea.
    const offshore = {
      ...coast,
      iceNow: () => (_: number, y: number) => y < 85 && y > 70,
    };
    expect(convoyTo(offshore, 300, 100, 7).by).toBe("air");
    // The ice is elsewhere.
    expect(convoyTo(ice(110), 300, 100, 7).by).toBe("sea");
  });

  it("in planes where no sea is near, and not over their target's land", () => {
    const { by, ways } = convoyTo(inland, 200, 101, 7);
    expect(by).toBe("air");
    for (const w of ways) {
      expect(w.fromY).toBeLessThan(60);
      expect(Math.hypot(w.toX - 200, w.toY - 101)).toBeLessThan(8);
    }
  });
});

describe("Convoys", () => {
  it("has them on their way during the warning, then landed, once", () => {
    const convoys = new Convoys(coast, W);
    convoys.set([visual()]);
    expect(convoys.at(999).guests).toHaveLength(0);
    const first = convoys.at(1000).guests;
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(first.every((g) => g.there < 0.2)).toBe(true);
    expect(first[0].unit.unitType).toBe(UT_TRANSPORT);
    expect(first[0].unit.ownerID).toBe(HIRED);
    expect(first.every((g) => g.unit.id < 0)).toBe(true);
    let landed = 0;
    for (let t = 1001; t < 1120; t++) landed += convoys.at(t).landed.length;
    expect(landed).toBe(first.length);
    expect(convoys.at(1120).guests).toHaveLength(0);
  });

  it("goes a little at every tick", () => {
    const convoys = new Convoys(inland, W);
    convoys.set([visual({ tile: 101 * W + 200 })]);
    for (let t = 1000; t < 1090; t++) {
      for (const { unit } of convoys.at(t).guests) {
        expect(unit.unitType).toBe(UT_TRANSPORT_PLANE);
        const dx = (unit.pos % W) - (unit.lastPos % W);
        const dy = Math.floor(unit.pos / W) - Math.floor(unit.lastPos / W);
        expect(Math.hypot(dx, dy)).toBeLessThan(3);
      }
    }
  });

  it("doesn't land again when a saved game is opened later", () => {
    const convoys = new Convoys(coast, W);
    convoys.set([visual({ other: 9 })]);
    const { guests, landed } = convoys.at(1099 + 1);
    expect(guests).toHaveLength(0);
    expect(landed).toHaveLength(0);
  });

  it("asks nothing of the map while nobody is hired", () => {
    const convoys = new Convoys(
      {
        isLand: () => expect.fail("looked at the map"),
        ownerAt: () => expect.fail("looked at the map"),
      },
      W,
    );
    convoys.set([visual({ kind: "embargo" })]);
    expect(convoys.at(1010).guests).toHaveLength(0);
  });
});
