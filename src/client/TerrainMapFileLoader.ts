import {
  CustomGameMap,
  GameMapId,
  GameMapSize,
} from "@sovnation/engine-api/game/GameTypes";
import { MapFiles } from "@sovnation/engine-api/game/MapFiles";
import { MapManifest } from "@sovnation/engine-api/game/MapManifest";
import {
  loadTerrainMap,
  TerrainMapData,
} from "@sovnation/engine-lib/game/TerrainMapLoader";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { FetchGameMapLoader } from "@sovnation/shared/FetchGameMapLoader";
import { loadMapFiles } from "@sovnation/shared/GameMapLoader";

export const terrainMapFileLoader = new FetchGameMapLoader((path) =>
  assetUrl(`maps/${path}`),
);

const terrainMaps = new Map<string, Promise<TerrainMapData>>();
const manifests = new Map<GameMapId, Promise<MapManifest>>();
/** A second copy of the last map's files, for the engine to take. */
let spare: { key: string; files: MapFiles } | null = null;

const keyOf = (map: GameMapId, mapSize: GameMapSize) => `${map}:${mapSize}`;

/**
 * A map's manifest, fetched once. The Custom map's is not kept: it is the
 * loaded scenario's (FetchGameMapLoader.setCustomMap), which changes.
 */
export function loadCachedManifest(map: GameMapId): Promise<MapManifest> {
  if (map === CustomGameMap) {
    return terrainMapFileLoader.getMapData(map).manifest();
  }
  let manifest = manifests.get(map);
  if (manifest === undefined) {
    manifest = terrainMapFileLoader.getMapData(map).manifest();
    manifest.catch(() => manifests.delete(map));
    manifests.set(map, manifest);
  }
  return manifest;
}

/**
 * The maps the client draws on, built once per map and size, but each time
 * for the Custom map, whose files change with the scenario.
 */
export async function loadCachedTerrainMap(
  map: GameMapId,
  mapSize: GameMapSize,
): Promise<TerrainMapData> {
  if (map === CustomGameMap) {
    return loadTerrainMap(
      await loadMapFiles(terrainMapFileLoader, map, mapSize),
    );
  }
  const key = keyOf(map, mapSize);
  let terrain = terrainMaps.get(key);
  if (terrain === undefined) {
    terrain = loadMapFiles(terrainMapFileLoader, map, mapSize).then((files) => {
      spare = { key, files: copyOf(files) };
      return loadTerrainMap(files);
    });
    terrain.catch(() => terrainMaps.delete(key));
    terrainMaps.set(key, terrain);
  }
  return terrain;
}

/** The map's files for the engine, which takes them over: they are fetched
 *  and unzipped once for the page and for it. */
export async function mapFilesForEngine(
  map: GameMapId,
  mapSize: GameMapSize,
): Promise<MapFiles> {
  if (spare?.key === keyOf(map, mapSize)) {
    const { files } = spare;
    spare = null;
    return files;
  }
  return loadMapFiles(terrainMapFileLoader, map, mapSize);
}

function copyOf(files: MapFiles): MapFiles {
  return {
    ...files,
    // A compact map scales its manifest in place.
    manifest: structuredClone(files.manifest),
    mapBin: files.mapBin?.slice(),
    map4xBin: files.map4xBin?.slice(),
    map16xBin: files.map16xBin?.slice(),
  };
}
