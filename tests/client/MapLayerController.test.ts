import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameMapSize, GameMapType } from "@sovnation/engine-api/game/GameTypes";
import type { MapLayer } from "@sovnation/engine-api/game/MapFiles";
import type { TerrainMapData } from "@sovnation/engine-lib/game/TerrainMapLoader";
import type { GameMapLoader } from "@sovnation/shared/GameMapLoader";
import { MapLayerController } from "../../src/client/controllers/MapLayerController";
import type { MapRenderer } from "../../src/client/render/gl";
import { MAP_LAYERS_KEY, UserSettings } from "../../src/client/UserSettings";

const LAYERS: MapLayer[] = [
  { id: "forest", placement: "land", nukeable: true, alpha: 0.8 },
  { id: "reef", placement: "water" },
];

/**
 * Start the controller on a map with LAYERS and record what it tells the
 * renderer, and what it loads.
 */
async function startGame(map = GameMapType.Ommatrypta) {
  const visibility: [string, boolean][] = [];
  const alphas: [string, number][] = [];
  const loaded: [string, boolean][] = [];
  let pictures: string[] = [];
  const view = {
    setMapLayers: (_: MapLayer[], images: Map<string, ImageBitmap>) => {
      pictures = [...images.keys()];
    },
    setLayerVisible: (id: string, visible: boolean) =>
      visibility.push([id, visible]),
    setLayerAlpha: (id: string, alpha: number) => alphas.push([id, alpha]),
  } as unknown as MapRenderer;
  const loader = {
    getMapData: () => ({
      layerImage: async (id: string, compact: boolean) => {
        loaded.push([id, compact]);
        return {} as ImageBitmap;
      },
    }),
  } as unknown as GameMapLoader;
  new MapLayerController(
    view,
    { layers: LAYERS } as TerrainMapData,
    new UserSettings(),
    map,
    GameMapSize.Normal,
    loader,
    new AbortController().signal,
  ).init();
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { visibility, alphas, loaded, pictures };
}

describe("MapLayerController", () => {
  beforeEach(() => {
    localStorage.clear();
    const settings = new UserSettings();
    settings.setGraphicsOverrides({});
    settings.removeCached(MAP_LAYERS_KEY);
  });

  it("applies each layer's stored state once the images load", async () => {
    new UserSettings().setGraphicsOverrides({
      mapLayerVisibility: { forest: false },
      mapLayerAlpha: { reef: 0.3 },
    });

    const { visibility, alphas } = await startGame();

    expect(visibility).toEqual([
      ["forest", false],
      ["reef", true],
    ]);
    expect(alphas).toEqual([
      ["forest", 0.8],
      ["reef", 0.3],
    ]);
  });

  it("starts with every layer hidden when the Map Layers switch is off", async () => {
    new UserSettings().toggleMapLayers();

    const { visibility } = await startGame();

    expect(visibility).toEqual([
      ["forest", false],
      ["reef", false],
    ]);
  });

  describe("on the Earth, which is painted from its pictures", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("loads the smaller ones, and the altitude", async () => {
      vi.stubGlobal("createImageBitmap", async () => ({}));
      const asked: string[] = [];
      vi.stubGlobal("fetch", async (url: string) => {
        asked.push(url);
        return { ok: true, blob: async () => ({}) };
      });

      const { loaded, pictures } = await startGame(GameMapType.World4000);

      expect(loaded).toEqual([
        ["forest", true],
        ["reef", true],
      ]);
      expect(asked).toHaveLength(1);
      expect(asked[0]).toContain("altitude");
      expect(pictures.sort()).toEqual(["altitude", "forest", "reef"]);
    });

    it("does without the altitude when it cannot be had", async () => {
      vi.stubGlobal("fetch", async () => ({ ok: false, statusText: "gone" }));
      const warned = vi.spyOn(console, "warn").mockImplementation(() => {});

      const { pictures } = await startGame(GameMapType.World4000);

      expect(pictures).toEqual(["forest", "reef"]);
      expect(warned).toHaveBeenCalled();
    });
  });
});
