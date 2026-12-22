import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { type Season, seasonAt } from "@sovnation/engine-lib/game/Seasons";
import { describe, expect, it } from "vitest";
import { landscapes } from "../../../src/client/sound/Landscapes";

describe("landscapes", () => {
  const [w, h] = [4000, 1950];
  const at = landscapes({
    width: () => w,
    height: () => h,
    ref: (x: number, y: number) => y * w + x,
    x: (t: number) => t % w,
    y: (t: number) => Math.floor(t / w),
    isWater: () => false,
    isLand: () => true,
    terrainType: () => TerrainType.Plains,
  } as unknown as GameMap);
  const over = (lat: number, lon: number, season: Season | null = null) =>
    at(
      Math.round(((lon + 169.6) / 362.7) * w),
      Math.round(((90.3 - lat) / 175.5) * h),
      season,
    );

  it("follows the towns: cicadas in Tunis, the desert's wind in Tozeur", () => {
    expect(over(36.6, 9.8)).toBe("amb/south");
    expect(over(33.9, 8.1)).toBe("amb/desert");
    expect(over(48, 2)).toBe("amb/land");
  });

  it("is only wind where snow lies on the ground", () => {
    // A game begins in late April: the July and the January that follow.
    const [summer, winter] = [seasonAt(2_300), seasonAt(8_300)];
    expect(over(56, 40, summer)).toBe("amb/land");
    expect(over(56, 40, winter)).toBe("amb/cold");
    expect(over(36.6, 9.8, summer)).toBe("amb/south");
  });
});
