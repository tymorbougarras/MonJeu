import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { GunZones } from "../../src/client/GunZones";
import { GunSide } from "../../src/client/render/frame/derive/GunWaters";
import type { GameView, UnitView } from "../../src/client/view";

/** The sea is north of y 100, and the shore belongs to `holder`. */
const W = 400;
let holder = 2;
let peace = 0;
let terrain = 0;
const country = (id: number, friends: number[] = []) => ({
  smallID: () => id,
  isAlive: () => true,
  isFriendly: (other: { smallID(): number }) =>
    friends.includes(other.smallID()),
  peaceUntil: () => peace,
});
const me = country(1, [3]);
const foe = country(2);
const ally = country(3);
const game = {
  myPlayer: () => me,
  ticks: () => 100,
  terrainVersion: () => terrain,
  width: () => W,
  height: () => 200,
  ref: (x: number, y: number) => y * W + x,
  x: (t: TileRef) => t % W,
  y: (t: TileRef) => Math.floor(t / W),
  isValidCoord: (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < 200,
  isWater: (t: TileRef) => t < 100 * W,
  isShore: (t: TileRef) => Math.floor(t / W) === 100,
  ownerID: () => holder,
} as unknown as GameView;
const battery = (id: number, owner: unknown, x = 100) =>
  ({
    id: () => id,
    owner: () => owner,
    tile: () => 100 * W + x,
    level: () => 1,
    isActive: () => true,
    isUnderConstruction: () => false,
  }) as unknown as UnitView;

describe("GunZones", () => {
  beforeEach(() => {
    holder = 2;
    peace = 0;
    terrain = 0;
  });

  const allSeen = (zones: GunZones, batteries: UnitView[]) => {
    let last = zones.standing(batteries);
    for (let i = 1; i < 4; i++) last = zones.standing(batteries);
    return last;
  };

  it("looks at a few batteries at a time, and at all of them in a few calls", () => {
    const zones = new GunZones(game);
    const many = Array.from({ length: 40 }, (_, i) => battery(i, foe));
    // All at first: a saved game opens paused.
    const all = zones.standing(many);
    expect(all).toHaveLength(40);
    expect(all.every((z) => z.side === GunSide.Hostile)).toBe(true);
    holder = 1;
    const lost = (now: typeof all) =>
      now.filter((z) => z.strip.isEmpty()).length;
    expect(lost(zones.standing(many))).toBe(10);
    expect(lost(zones.standing(many))).toBe(20);
    expect(lost(allSeen(zones, many))).toBe(40);
    // A new one is seen at once, one that is gone goes at once.
    expect(zones.standing([...many, battery(41, foe)])).toHaveLength(41);
    expect(zones.standing(many.slice(1))).toHaveLength(39);
  });

  it("says nothing of friends unless asked", () => {
    const zones = new GunZones(game);
    const guns = [battery(1, foe), battery(2, ally), battery(3, me)];
    const sides = () => allSeen(zones, guns).map((z) => z.side);
    expect(sides()).toEqual([GunSide.Hostile, GunSide.Mine]);
    peace = 500;
    expect(sides()).toEqual([GunSide.Mine]);
    expect(new GunZones(game).of(guns).map((z) => z.side)).toEqual([
      GunSide.Quiet,
      GunSide.Quiet,
      GunSide.Mine,
    ]);
  });

  it("defends more coast at each level, no wider", () => {
    const zones = new GunZones(game);
    const strong = { ...battery(1, foe, 200), level: () => 3 };
    const [one] = zones.of([battery(2, foe, 200)]);
    const [three] = zones.of([strong as unknown as UnitView]);
    for (const [zone, reach] of [
      [one, 40],
      [three, 56],
    ] as const) {
      expect(zone.strip.ringAt(200 + reach, 99)).toBe(1);
      expect(zone.strip.ringAt(200 + reach + 6, 99)).toBe(0);
      expect(zone.strip.ringAt(200, 95)).toBe(5);
      expect(zone.strip.ringAt(200, 94)).toBe(0);
    }
  });

  it("keeps a strip until its coast or the land changes", () => {
    const zones = new GunZones(game);
    const guns = [battery(1, foe)];
    const [{ strip }] = allSeen(zones, guns);
    expect(strip.ringAt(100, 99)).toBe(1);
    expect(allSeen(zones, guns)[0].strip).toBe(strip);
    holder = 1;
    const [taken] = allSeen(zones, guns);
    expect(taken.strip.ringAt(100, 99)).toBe(0);
    terrain = 1;
    expect(allSeen(zones, guns)[0].strip).not.toBe(taken.strip);
  });
});
