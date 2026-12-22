import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { describe, expect, it } from "vitest";
import { landscapes } from "../../../src/client/sound/Landscapes";

describe("landscapes", () => {
  const [w, h] = [4000, 1950];
  const at = landscapes({
    width: () => w,
    height: () => h,
    ref: (x: number, y: number) => y * w + x,
    isWater: () => false,
    terrainType: () => TerrainType.Plains,
  });
  const over = (lat: number, lon: number) =>
    at(
      Math.round(((lon + 169.6) / 362.7) * w),
      Math.round(((90.3 - lat) / 175.5) * h),
      null,
    );

  it("follows the towns: cicadas in Tunis, the desert's wind in Tozeur", () => {
    expect(over(36.6, 9.8)).toBe("amb/south");
    expect(over(33.9, 8.1)).toBe("amb/desert");
    expect(over(48, 2)).toBe("amb/land");
  });
});
