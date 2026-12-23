import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { Ground } from "./Seasons";

/**
 * SovNation climate: what the ground does to armies on the Earth map. Which
 * ground lies where follows the seasons (Seasons.ts); in a game without any,
 * the land beyond the polar circles is frozen all year. No farm stands there
 * either way.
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
 * How many plains tiles of marching one tile of this land is worth, by its
 * relief alone (armies march at ARMY_TILES_PER_TICK over plains).
 */
export function marchCost(map: GameMap, tile: TileRef): number {
  switch (map.terrainType(tile)) {
    case TerrainType.Highland:
      return 1.6;
    case TerrainType.Mountain:
      return 3.5;
    default:
      return 1;
  }
}

/** What a ground does to whoever fights or walks on it. */
export interface GroundRule {
  /** Times slower an army walks. */
  march: number;
  /** Times more troops an attack loses. */
  loss: number;
  /** Times slower an attack goes. */
  slow: number;
}

/**
 * Water to the knees slows everyone. Mud holds armies back, snow makes attacks bloody, and the land where it
 * never melts does both: planes are the way over it.
 */
export const GROUND_RULES: Readonly<Record<Ground, GroundRule>> = {
  [Ground.Firm]: { march: 1, loss: 1, slow: 1 },
  [Ground.Mud]: { march: 1.8, loss: 1, slow: 1.6 },
  [Ground.Snow]: { march: 1.4, loss: 1.4, slow: 1.6 },
  [Ground.Polar]: { march: 1.6, loss: 1.6, slow: 2.4 },
  // Nobody attacks there on foot (ClosedGround.ts); this is for a landing.
  [Ground.Flood]: { march: 2.2, loss: 1, slow: 1.6 },
};

/**
 * Over its own land an army feels only this share of the terrain's slowness
 * (marchCost), and never more than MAX_MARCH_COST: at full cost it crawled
 * over mountains, as if stuck. Attacks keep the full cost.
 */
export const TERRAIN_MARCH_SHARE = 0.4;
export const MAX_MARCH_COST = 2.2;
/** The most mud or snow makes of it: an army never looks stuck. */
export const MAX_GROUND_COST = 3;

/**
 * How many plains cells one cell of land is worth to a march over one's own
 * land, from the relief's full cost (marchCost).
 */
export function homeMarchCost(terrainCost: number): number {
  return Math.min(MAX_MARCH_COST, 1 + (terrainCost - 1) * TERRAIN_MARCH_SHARE);
}

/** The same with what the season makes of the ground. */
export function fieldMarchCost(
  map: GameMap,
  tile: TileRef,
  ground: Ground,
): number {
  return Math.min(
    MAX_GROUND_COST,
    homeMarchCost(marchCost(map, tile)) * GROUND_RULES[ground].march,
  );
}
