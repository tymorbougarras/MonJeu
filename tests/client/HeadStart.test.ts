import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = path.join(__dirname, "../testdata/maps/plains");

vi.mock("../../src/client/WorkerClient", () => ({
  loadGameWorker: vi.fn(async () => ({})),
}));
vi.mock("../../src/client/controllers/MapLayerController", () => ({
  loadLayerImages: vi.fn(async () => new Map()),
}));
vi.mock("../../src/client/WhenPageIdle", () => ({
  whenPageIdle: (task: () => void) => queueMicrotask(task),
}));
vi.mock("@sovnation/shared/AssetUrls", () => ({
  assetUrl: (asked: string) => `/${asked}`,
  getAssetManifest: () => ({
    "atlases/unit-atlas.png": "",
    "atlases/unit-atlas.json": "",
    "sounds/horn.mp3": "",
  }),
}));

describe("what a game opens with, got ready in the menus", () => {
  const asked: string[] = [];

  beforeEach(() => {
    vi.resetModules();
    asked.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const name = url.split("/").pop()!;
        asked.push(name);
        return new Response(
          name.startsWith("unit") ? "" : fs.readFileSync(path.join(DIR, name)),
        );
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("leaves the game nothing to fetch but what changes", async () => {
    const { takeHeadStart } = await import("../../src/client/HeadStart");
    const { loadGameWorker } = await import("../../src/client/WorkerClient");
    const files = await import("../../src/client/TerrainMapFileLoader");
    const { GameMapSize, GameMapType } =
      await import("@sovnation/engine-api/game/GameTypes");
    await takeHeadStart();
    expect(loadGameWorker).toHaveBeenCalled();
    expect([...asked].sort()).toEqual([
      "manifest.json",
      "map.bin",
      "map4x.bin",
      "unit-atlas.png",
    ]);

    asked.length = 0;
    const earth = [GameMapType.World4000, GameMapSize.Normal] as const;
    await files.loadCachedTerrainMap(...earth);
    await files.mapFilesForEngine(...earth);
    expect(asked).toEqual([]);
  });

  it("is not taken by those who save their megabytes", async () => {
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    const { takeHeadStart } = await import("../../src/client/HeadStart");
    await takeHeadStart();
    expect(asked).toEqual([]);
  });
});
