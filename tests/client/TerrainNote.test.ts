import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import { describe, expect, test } from "vitest";
import "../../src/client/hud/layers/PlayerInfoOverlay";

// SovNation: the hover panel tells how hard the spot under the cursor is.
describe("terrain note", () => {
  function noteAt(type: TerrainType, ground = Ground.Firm, land = true) {
    const overlay = document.createElement("player-info-overlay") as any;
    overlay.game = {
      isLand: () => land,
      isWater: () => !land,
      terrainType: () => type,
      terrainByte: () => 0x80,
      x: () => 2700,
      y: () => 420,
      width: () => 4120,
      height: () => 2060,
      ticks: () => 13.8 * 600,
      config: () => ({
        seasons: () => true,
        seasonShift: () => 0,
        groundAt: () => ground,
      }),
    };
    return overlay.terrainNoteAt(0);
  }

  test("names mountains and highlands, nothing on plains or open sea", () => {
    expect(noteAt(TerrainType.Plains)).toBeNull();
    expect(noteAt(TerrainType.Mountain).key).toBe("mountains");
    expect(noteAt(TerrainType.Highland).key).toBe("highland");
    expect(noteAt(TerrainType.Mountain, Ground.Firm, false)).toBeNull();
  });

  test("says what the season does there, and for how long", () => {
    const snow = noteAt(TerrainType.Plains, Ground.Snow);
    expect(snow.key).toBe("snow");
    expect(snow.seconds).toBeGreaterThan(60);
    expect(snow.seconds).toBeLessThan(600);
    expect(noteAt(TerrainType.Mountain, Ground.Snow).key).toBe(
      "snow_mountains",
    );
    expect(noteAt(TerrainType.Highland, Ground.Mud).key).toBe("mud");
    expect(noteAt(TerrainType.Plains, Ground.Polar)).toEqual({
      key: "frozen",
      seconds: null,
    });
    expect(noteAt(TerrainType.Mountain, Ground.Polar).key).toBe(
      "frozen_mountains",
    );
    expect(noteAt(TerrainType.Plains, Ground.Snow, false).key).toBe("ice");
  });
});
