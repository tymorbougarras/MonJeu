import { GameMapSize, GameMapType } from "@sovnation/engine-api/game/GameTypes";
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DIR = path.join(__dirname, "../testdata/maps/plains");

/** The network: which files were asked for, and whether it is up. */
const asked: string[] = [];
let down = false;

vi.stubGlobal(
  "fetch",
  vi.fn(async (url: string) => {
    const name = url.split("/").pop()!.split("?")[0];
    asked.push(name);
    if (down) throw new Error("offline");
    return new Response(fs.readFileSync(path.join(DIR, name)));
  }),
);

const EARTH = [GameMapType.World4000, GameMapSize.Normal] as const;

describe("the files of a map", () => {
  let loader: typeof import("../../src/client/TerrainMapFileLoader");

  beforeEach(async () => {
    vi.resetModules();
    asked.length = 0;
    down = false;
    loader = await import("../../src/client/TerrainMapFileLoader");
  });
  afterEach(() => vi.clearAllMocks());

  it("are fetched once for the page and the engine", async () => {
    const terrain = await loader.loadCachedTerrainMap(...EARTH);
    const files = await loader.mapFilesForEngine(...EARTH);
    expect(asked.sort()).toEqual(["manifest.json", "map.bin", "map4x.bin"]);
    expect(files.mapBin).toEqual(
      new Uint8Array(fs.readFileSync(path.join(DIR, "map.bin"))),
    );
    // They are the engine's own: it takes them away from the page.
    files.mapBin!.fill(0);
    expect(terrain.gameMap.isLand(terrain.gameMap.ref(50, 50))).toBe(true);
  });

  it("are asked for again by the next game", async () => {
    await loader.loadCachedTerrainMap(...EARTH);
    const first = await loader.mapFilesForEngine(...EARTH);
    const second = await loader.mapFilesForEngine(...EARTH);
    expect(second.mapBin).not.toBe(first.mapBin);
    expect(second.mapBin).toEqual(first.mapBin);
  });

  it("are shared by those who ask at the same time", async () => {
    const [one, two] = await Promise.all([
      loader.loadCachedTerrainMap(...EARTH),
      loader.loadCachedTerrainMap(...EARTH),
    ]);
    expect(two).toBe(one);
    expect(asked).toHaveLength(3);
  });

  it("can be asked for again after a failure", async () => {
    down = true;
    await expect(loader.loadCachedTerrainMap(...EARTH)).rejects.toThrow();
    down = false;
    const terrain = await loader.loadCachedTerrainMap(...EARTH);
    expect(terrain.gameMap.width()).toBeGreaterThan(0);
  });
});
