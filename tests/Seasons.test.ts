import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  ALWAYS_SNOW,
  climateCell,
  climateOf,
  Ground,
  groundAt,
  isIce,
  NO_FROST,
  SEASON_STEP,
  seasonAt,
  ticksUntilChange,
  winterAt,
  yearAt,
  YEAR_TICKS,
} from "@sovnation/engine-lib/game/Seasons";
import { lonLatToTile } from "@sovnation/engine-lib/game/WorldEvents";
import { describe, expect, test } from "vitest";

const MIN = 600;

/** The Earth's size, all water or all land: the climate needs no more. */
function earth(land: boolean, w = 4120, h = 2060): GameMap {
  return {
    width: () => w,
    height: () => h,
    ref: (x: number, y: number) => y * w + x,
    x: (t: TileRef) => t % w,
    y: (t: TileRef) => Math.floor(t / w),
    isLand: () => land,
    isWater: () => !land,
    terrainByte: () => (land ? 0x80 : 0),
  } as unknown as GameMap;
}
const sea = earth(false);
const land = earth(true);
const at = (lon: number, lat: number) => lonLatToTile(sea, lon, lat);

/** Whether the water there is ice at that minute. */
const frozen = (lon: number, lat: number, minute: number) =>
  isIce(sea, at(lon, lat), seasonAt(minute * MIN));
const ground = (lon: number, lat: number, minute: number) =>
  groundAt(land, at(lon, lat), seasonAt(minute * MIN));

describe("the calendar", () => {
  test("a game begins in late April, a year is twenty minutes", () => {
    expect(yearAt(0)).toBeCloseTo(0.31, 10);
    expect(yearAt(YEAR_TICKS)).toBeCloseTo(0.31, 10);
    expect(yearAt(13.8 * MIN)).toBeCloseTo(0, 5);
    expect(yearAt(0, -YEAR_TICKS * 3)).toBeCloseTo(0.31, 10);
  });

  test("the two halves of the Earth have opposite winters", () => {
    expect(winterAt(0, true)).toBe(1);
    expect(winterAt(0, false)).toBe(0);
    expect(winterAt(0.5, true)).toBe(0);
    for (let y = 0; y < 1; y += 0.05) {
      expect(winterAt(y, true) + winterAt(y, false)).toBeCloseTo(1, 12);
    }
  });

  test("the season moves by steps, and comes back every year", () => {
    let changes = 0;
    for (let t = 1; t <= YEAR_TICKS; t++) {
      if (seasonAt(t) !== seasonAt(t - 1)) changes++;
    }
    // One more: the first spring, already thawed, ends with the summer.
    expect(changes).toBeLessThanOrEqual(YEAR_TICKS / SEASON_STEP + 1);
    expect(seasonAt(14 * MIN)).toBe(seasonAt(14 * MIN + YEAR_TICKS));
    expect(seasonAt(0, 14 * MIN)).toBe(seasonAt(14 * MIN));
  });
});

describe("what freezes", () => {
  const WINTER = 13.8;

  test("in the middle of the winter, where it does on the real Earth", () => {
    const freezes: [string, number, number][] = [
      ["the gulf of Finland", 26, 59.8],
      ["the gulf of Bothnia", 22, 64.8],
      ["the White Sea", 38.5, 65.3],
      ["the Volga", 44.5, 48.7],
      ["the Dnieper at Kiev", 30.5, 50.4],
      ["the sea of Azov", 36.8, 46.2],
      ["the north of the Caspian", 50, 45.9],
      ["the Ob", 83, 55],
      ["the Lena", 129.8, 62],
      ["the Amur", 135, 48.5],
      ["the sea of Okhotsk", 148, 58.5],
      ["the strait of Tartary", 141.5, 51],
      ["Hudson Bay", -85, 59],
      ["the Saint Lawrence", -70.5, 47.2],
      ["lake Superior", -88, 47.6],
    ];
    for (const [name, lon, lat] of freezes) {
      expect(frozen(lon, lat, WINTER), name).toBe(true);
      expect(frozen(lon, lat, 3.8), `${name} in July`).toBe(false);
    }
  });

  test("and never where the sea stays open all year", () => {
    const open: [string, number, number][] = [
      ["Bergen", 4.8, 60.4],
      ["Narvik", 16, 68.4],
      ["Murmansk", 33.5, 69.4],
      ["Reykjavik", -22, 64.1],
      ["the Sound", 12.7, 56],
      ["Yalta", 34.2, 44.3],
      ["the Bosphorus", 29, 41.1],
      ["Vancouver", -123.5, 49.2],
      ["Halifax", -63, 44.3],
      ["New York", -73.8, 40.4],
      ["Tokyo", 140, 35.5],
      ["Petropavlovsk", 159, 52.8],
      ["Shanghai", 122, 31],
      ["cape Horn", -67, -56],
    ];
    for (const [name, lon, lat] of open) {
      for (let minute = 0; minute < 20; minute += 0.5) {
        expect(frozen(lon, lat, minute), name).toBe(false);
      }
    }
  });

  test("the route of the Arctic opens for the summer only", () => {
    for (const [lon, lat] of [
      [65, 71],
      [150, 72],
      [170, 70],
    ] as const) {
      expect(frozen(lon, lat, 4)).toBe(false);
      expect(frozen(lon, lat, WINTER)).toBe(true);
    }
  });

  test("ice comes in and goes out without ever flickering", () => {
    const climate = climateOf(sea);
    for (const [lon, lat] of [
      [26, 59.8],
      [-85, 59],
      [44.5, 48.7],
    ]) {
      expect(
        climate.frost[climateCell(climate, sea, at(lon, lat))],
      ).toBeLessThan(NO_FROST);
      let changes = 0;
      for (let t = 0; t < YEAR_TICKS; t += SEASON_STEP) {
        const a = isIce(sea, at(lon, lat), seasonAt(t));
        if (a !== isIce(sea, at(lon, lat), seasonAt(t + SEASON_STEP))) {
          changes++;
        }
      }
      expect(changes).toBe(2);
    }
  });
});

describe("the ground", () => {
  test("Moscow: firm in summer, mud, snow, mud again", () => {
    const seen: Ground[] = [];
    for (let t = 0; t < YEAR_TICKS + 2_000; t += SEASON_STEP) {
      const g = groundAt(land, at(37.6, 55.7), seasonAt(t));
      if (seen[seen.length - 1] !== g) seen.push(g);
    }
    expect(seen).toEqual([
      Ground.Firm,
      Ground.Mud,
      Ground.Snow,
      Ground.Mud,
      Ground.Firm,
    ]);
  });

  test("nobody begins in the snow or in the mud", () => {
    for (const [lon, lat] of [
      [37.6, 55.7],
      [-97, 58],
      [90, 60],
      [25, 65],
      [-150, 65],
    ]) {
      for (let minute = 0; minute < 4; minute += 0.4) {
        expect(ground(lon, lat, minute)).toBe(Ground.Firm);
      }
    }
    // The spring after has its mud.
    expect(ground(90, 60, 20)).not.toBe(Ground.Firm);
  });

  test("Greenland's ice sheet never melts, Paris and Cairo see no snow", () => {
    for (let minute = 0; minute < 40; minute++) {
      expect(ground(-41, 75, minute)).toBe(Ground.Polar);
      expect(ground(2, 49, minute)).toBe(Ground.Firm);
      expect(ground(31, 30, minute)).toBe(Ground.Firm);
    }
    expect(ALWAYS_SNOW).toBeGreaterThan(0);
  });

  test("open water is no ground, ice walks like snow", () => {
    expect(groundAt(sea, at(26, 59.8), seasonAt(4 * MIN))).toBe(Ground.Firm);
    expect(groundAt(sea, at(26, 59.8), seasonAt(13 * MIN))).toBe(Ground.Snow);
  });

  test("a map of another size has the same climate", () => {
    const small = earth(true, 412, 206);
    const t = lonLatToTile(small, 90, 60);
    expect(groundAt(small, t, seasonAt(13.8 * MIN))).toBe(Ground.Snow);
  });

  test("tells when it changes", () => {
    const moscow = at(37.6, 55.7);
    const now = 13.8 * MIN;
    const left = ticksUntilChange(land, moscow, now)!;
    expect(groundAt(land, moscow, seasonAt(now + left - 1))).toBe(Ground.Snow);
    expect(groundAt(land, moscow, seasonAt(now + left))).toBe(Ground.Mud);
    expect(ticksUntilChange(land, at(31, 30), now)).toBeNull();
    expect(ticksUntilChange(land, at(-41, 75), now)).toBeNull();
  });
});
