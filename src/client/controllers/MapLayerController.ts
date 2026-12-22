/**
 * MapLayerController — loads map-layer images (off the critical path) and
 * applies initial visibility from user settings.
 *
 * The renderer tolerates missing layers (warn + skip) until images arrive,
 * so the game starts without blocking on layer images.
 */

import {
  GameMapId,
  GameMapSize,
  GameMapType,
} from "@sovnation/engine-api/game/GameTypes";
import { MapLayer } from "@sovnation/engine-api/game/MapFiles";
import { TerrainMapData } from "@sovnation/engine-lib/game/TerrainMapLoader";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { GameMapLoader } from "@sovnation/shared/GameMapLoader";
import { Controller } from "../Controller";
import { pushMapLayerState } from "../MapLayerSettings";
import { MapRenderer } from "../render/gl";
import { ALTITUDE } from "../render/gl/passes/MapPaint";
import { UserSettings } from "../UserSettings";

export class MapLayerController implements Controller {
  constructor(
    private readonly view: MapRenderer,
    private readonly gameMap: TerrainMapData,
    private readonly userSettings: UserSettings,
    private readonly gameMapType: GameMapId,
    private readonly gameMapSize: GameMapSize,
    private readonly mapLoader: GameMapLoader,
    private readonly abortSignal: AbortSignal,
  ) {}

  init() {
    if (!this.gameMap.layers?.length) return;

    // Layer images loaded off the critical path. Start fetching now;
    // the renderer tolerates missing layers (warn + skip) until they
    // arrive.
    loadLayerImages(
      this.gameMapType,
      this.gameMapSize,
      this.mapLoader,
      this.gameMap.layers,
    )
      .then((images) => {
        if (!this.abortSignal.aborted) {
          this.view.setMapLayers(this.gameMap.layers!, images);
          pushMapLayerState(
            this.userSettings,
            this.gameMap.layers!,
            (id, visible) => this.view.setLayerVisible(id, visible),
            (id, alpha) => this.view.setLayerAlpha(id, alpha),
          );
        }
      })
      .catch((e) =>
        console.warn("[MapLayerController] Failed to load layer images:", e),
      );
  }
}

/**
 * Load the layer images for a map that already has layer definitions.
 * Compact games load the map4x-sized variant, matching the grid they draw on.
 * The Earth is painted from them (MapPaint.ts), for which that variant is
 * fine enough, and from its altitude.
 */
export async function loadLayerImages(
  map: GameMapId,
  mapSize: GameMapSize,
  terrainMapFileLoader: GameMapLoader,
  layers: MapLayer[],
): Promise<Map<string, ImageBitmap>> {
  const mapFiles = terrainMapFileLoader.getMapData(map);
  const painted = map === GameMapType.World4000;
  const compact = painted || mapSize === GameMapSize.Compact;
  const images = new Map<string, ImageBitmap>();
  if (painted) {
    try {
      images.set(ALTITUDE, await pictureAt("images/globe/altitude.webp"));
    } catch (e) {
      console.warn("[MapLoader] Failed to load the altitude:", e);
    }
  }
  await Promise.all(
    layers.map(async (layer) => {
      try {
        images.set(layer.id, await mapFiles.layerImage(layer.id, compact));
      } catch (e) {
        console.warn(
          `[MapLoader] Failed to load layer "${layer.id}" for map ${map}: ${e}`,
        );
      }
    }),
  );
  return images;
}

async function pictureAt(path: string): Promise<ImageBitmap> {
  const response = await fetch(assetUrl(path));
  if (!response.ok) throw new Error(response.statusText);
  return createImageBitmap(await response.blob());
}
