import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { describe, expect, test } from "vitest";
import "../../src/client/hud/layers/PlayerInfoOverlay";

// SovNation: the hover panel tells how hard the land under the cursor is.
describe("terrain note", () => {
  function noteAt(type: TerrainType, row: number, land = true) {
    const overlay = document.createElement("player-info-overlay") as any;
    overlay.game = {
      isLand: () => land,
      terrainType: () => type,
      y: () => row,
      height: () => 2060,
      config: () => ({ resourceRegions: () => true }),
    };
    return overlay.terrainNoteAt(0);
  }

  test("names mountains, highlands and frozen land, nothing on plains or sea", () => {
    expect(noteAt(TerrainType.Plains, 1000)).toBeNull();
    expect(noteAt(TerrainType.Mountain, 1000)).toBe("terrain_note.mountains");
    expect(noteAt(TerrainType.Highland, 1000)).toBe("terrain_note.highland");
    expect(noteAt(TerrainType.Plains, 50)).toBe("terrain_note.frozen");
    expect(noteAt(TerrainType.Mountain, 2050)).toBe(
      "terrain_note.frozen_mountains",
    );
    expect(noteAt(TerrainType.Mountain, 1000, false)).toBeNull();
  });
});
