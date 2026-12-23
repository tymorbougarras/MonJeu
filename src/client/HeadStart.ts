import { GameMapSize, GameMapType } from "@sovnation/engine-api/game/GameTypes";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { climateOf } from "@sovnation/engine-lib/game/Seasons";
import { assetUrl, getAssetManifest } from "@sovnation/shared/AssetUrls";
import { loadLayerImages } from "./controllers/MapLayerController";
import {
  loadCachedTerrainMap,
  terrainMapFileLoader,
} from "./TerrainMapFileLoader";
import { whenPageIdle } from "./WhenPageIdle";
import { loadGameWorker } from "./WorkerClient";

/**
 * What every game on the Earth opens with, fetched and worked out while the
 * player is still in the menus: the engine's code, the map, its rivers and
 * climate, the pictures it is drawn with. One step at each idle moment, so
 * the menus never wait. A step that fails is left to the game that needs it.
 */
export async function takeHeadStart(): Promise<void> {
  // Whoever counts their megabytes may only be passing by.
  const { connection } = navigator as { connection?: { saveData?: boolean } };
  if (connection?.saveData === true) return;
  const earth = GameMapType.World4000;
  const size = GameMapSize.Normal;
  await idle();
  await loadGameWorker();
  await idle();
  const terrain = await loadCachedTerrainMap(earth, size);
  await idle();
  riversOf(terrain.gameMap);
  await idle();
  climateOf(terrain.gameMap);
  // The rest is for the browser's cache: the game asks for it again.
  for (const path of Object.keys(getAssetManifest())) {
    if (!/^atlases\/.*\.png$/.test(path)) continue;
    await idle();
    await (await fetch(assetUrl(path))).blob();
  }
  await idle();
  const pictures = await loadLayerImages(
    earth,
    size,
    terrainMapFileLoader,
    terrain.layers ?? [],
  );
  for (const picture of pictures.values()) picture.close();
}

const idle = () => new Promise<void>((resolve) => whenPageIdle(resolve));
