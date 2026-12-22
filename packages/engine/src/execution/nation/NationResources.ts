import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  RESOURCE_TYPES,
  resourceAreaAt,
  ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Game, Player } from "../../game/Game";
import { incomePerMinute, randTerritoryTileArray } from "./NationUtils";

/**
 * How nations go after the resource sites (oil, gold, grain...) on their own
 * land. A site pays its price back in four minutes, so a nation that holds
 * land in a region wants one as soon as its first cities stand, and a smart
 * one holds back other purchases for the little while it takes to afford it.
 */
interface SiteTuning {
  /** Cities it owns before thinking of a site. */
  minCities: number;
  /** Most sites it runs. */
  maxSites: number;
  /** Minutes of income it waits for a site rather than buy something else. */
  holdMinutes: number;
}

const SITE_TUNING: Record<Difficulty, SiteTuning> = {
  [Difficulty.Easy]: { minCities: 5, maxSites: 1, holdMinutes: 0 },
  [Difficulty.Medium]: { minCities: 4, maxSites: 2, holdMinutes: 1 },
  [Difficulty.Hard]: { minCities: 3, maxSites: 3, holdMinutes: 2 },
  [Difficulty.Impossible]: { minCities: 3, maxSites: 4, holdMinutes: 2 },
};

/** Tiles of its land it looks at to know which regions it holds a part of. */
const LAND_SAMPLES = 40;

export interface WantedSite {
  type: ResourceType;
  tile: TileRef;
  cost: Gold;
}

/**
 * The cheapest site the nation could put on its land, whether it has the
 * gold or not, or null: none in reach, or it has all the sites it wants. A
 * pure function of the game, so that it needs no memory of its own.
 */
export function wantedResourceSite(
  game: Game,
  player: Player,
): WantedSite | null {
  const config = game.config();
  if (!config.resourceRegions()) return null;
  const tuning = SITE_TUNING[config.gameConfig().difficulty];
  let sites = 0;
  for (const type of RESOURCE_TYPES) sites += player.unitsOwned(type);
  if (sites >= tuning.maxSites) return null;
  if (
    !config.isUnitDisabled(UnitType.City) &&
    player.unitsOwned(UnitType.City) < tuning.minCities
  ) {
    return null;
  }

  const offers = RESOURCE_TYPES.filter((type) => !config.isUnitDisabled(type))
    .map((type) => ({ type, cost: game.unitInfo(type).cost(game, player) }))
    .sort((a, b) => (a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0));
  // Nothing it could pay for soon: no need to look at its land.
  const soon =
    player.gold() +
    BigInt(Math.floor(incomePerMinute(game, player) * tuning.holdMinutes));
  const within = offers.filter(({ cost }) => cost <= soon);
  if (within.length === 0) return null;

  // Its own seed: asking twice in a tick gives the same answer.
  const random = new PseudoRandom(game.ticks() * 1024 + player.smallID());
  const tiles = randTerritoryTileArray(random, game, player, LAND_SAMPLES);
  for (const { type, cost } of within) {
    for (const tile of tiles) {
      if (resourceAreaAt(game, type, tile) < 0) continue;
      if (player.canBuild(type, tile, null, true) === false) continue;
      return { type, tile, cost };
    }
  }
  return null;
}
