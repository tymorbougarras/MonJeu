import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";

/**
 * SovNation climate: on the Earth map, land beyond the polar circles is
 * frozen. Frozen land, like mountains, is slow and costly to cross and to
 * conquer, which makes planes the way over it (and stops Antarctica from
 * being free real estate).
 *
 * The Earth map (World 4000) is an equirectangular projection covering
 * 90°N..90°S, so a tile's latitude follows from its row.
 */
export const POLAR_LATITUDE = 66.5;

/** Maps that span the whole globe, poles included. */
export function hasPolarClimate(
  map: GameMapType | string | undefined,
): boolean {
  return map === GameMapType.World4000;
}

/** Latitude of the middle of row `y`, in degrees (+ north). */
export function latitudeOfRow(y: number, height: number): number {
  return 90 - ((y + 0.5) / height) * 180;
}

/** First and last+1 rows of the temperate band (frozen outside it). */
export function temperateRows(height: number): { from: number; to: number } {
  const band = ((90 - POLAR_LATITUDE) / 180) * height;
  return { from: Math.ceil(band), to: Math.floor(height - band) };
}

export function isFrozenTile(
  map: GameMap,
  tile: TileRef,
  polar: boolean,
): boolean {
  if (!polar || !map.isLand(tile)) return false;
  const { from, to } = temperateRows(map.height());
  const y = map.y(tile);
  return y < from || y >= to;
}

/** Where a farm can stand: temperate plains. */
export function isFarmland(
  map: GameMap,
  tile: TileRef,
  polar: boolean,
): boolean {
  return (
    map.isLand(tile) &&
    map.terrainType(tile) === TerrainType.Plains &&
    !isFrozenTile(map, tile, polar)
  );
}

/**
 * How many plains tiles of marching one tile of this land is worth (armies
 * march at ARMY_TILES_PER_TICK over plains).
 */
export function marchCost(map: GameMap, tile: TileRef, polar: boolean): number {
  let cost: number;
  switch (map.terrainType(tile)) {
    case TerrainType.Highland:
      cost = 1.6;
      break;
    case TerrainType.Mountain:
      cost = 3.5;
      break;
    default:
      cost = 1;
  }
  return isFrozenTile(map, tile, polar) ? cost * FROZEN_MARCH_MULT : cost;
}

/** Frozen land: slower marches, bloodier and slower attacks. */
export const FROZEN_MARCH_MULT = 2.5;
export const FROZEN_ATTACK_LOSS_MULT = 1.6;
export const FROZEN_ATTACK_SPEED_MULT = 2.4;
