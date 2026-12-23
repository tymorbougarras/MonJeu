import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  Gold,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ENDGAME_URANIUM_MINUTE } from "@sovnation/engine-lib/game/Balance";
import {
  boxMeetsRegion,
  fullResourceRegions,
  RESOURCE_TYPES,
  resourceAreaAt,
  ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { Game, Player } from "../../game/Game";
import {
  borderBoundingBox,
  incomePerMinute,
  randTerritoryTileArray,
} from "./NationUtils";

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

/** A uranium mine is worth more than any site when it opens the endgame at least this much sooner. */
const URANIUM_LEAD_SECONDS = 3 * 60;

/** Tiles of its land it looks at to know which regions it holds a part of. */
const LAND_SAMPLES = 24;
const NO_REGION: ReadonlySet<number> = new Set();

export interface WantedSite {
  type: ResourceType;
  tile: TileRef;
  cost: Gold;
}

/** A kind of site at its price. */
export type SiteOffer = Omit<WantedSite, "tile">;

/**
 * Whether a uranium mine would give the nation silos, bombs and airports
 * well before the others. Nobody thinks of it on Easy, one in two on Medium.
 */
function wantsUranium(game: Game, player: Player): boolean {
  const config = game.config();
  const { difficulty } = config.gameConfig();
  if (difficulty === Difficulty.Easy) return false;
  if (difficulty === Difficulty.Medium && player.smallID() % 2 === 0) {
    return false;
  }
  // One is enough, and the endgame only counts it once it is finished
  if (player.unitsOwned(UnitType.UraniumMine) > 0) return false;
  const withMine = Math.max(
    game.elapsedGameSeconds(),
    ENDGAME_URANIUM_MINUTE * 60,
  );
  return (
    config.endgameOpensAtSeconds(player) - withMine >= URANIUM_LEAD_SECONDS
  );
}

/**
 * The kinds of site the nation could pay for soon, cheapest first (uranium
 * before them all when it wants it): none when it has all the sites it
 * wants, or its first cities still to build.
 */
export function resourceOffers(game: Game, player: Player): SiteOffer[] {
  const config = game.config();
  if (!config.resourceRegions()) return [];
  const tuning = SITE_TUNING[config.gameConfig().difficulty];
  let sites = 0;
  for (const type of RESOURCE_TYPES) sites += player.unitsOwned(type);
  if (sites >= tuning.maxSites) return [];
  if (
    !config.isUnitDisabled(UnitType.City) &&
    player.unitsOwned(UnitType.City) < tuning.minCities
  ) {
    return [];
  }

  const offers = RESOURCE_TYPES.filter((type) => !config.isUnitDisabled(type))
    .map((type) => ({ type, cost: game.unitInfo(type).cost(game, player) }))
    .sort((a, b) => (a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0));
  const soon =
    player.gold() +
    BigInt(Math.floor(incomePerMinute(game, player) * tuning.holdMinutes));
  const payable = offers.filter(({ cost }) => cost <= soon);
  const uranium = payable.find(({ type }) => type === UnitType.UraniumMine);
  if (uranium === undefined || !wantsUranium(game, player)) return payable;
  return [uranium, ...payable.filter((offer) => offer !== uranium)];
}

/**
 * The first of `offers` (by default, all it could pay for soon) the nation
 * could put on its land, or null. A pure function of the game, so that it
 * needs no memory of its own. Looking at its land is the slow part, and every
 * nation does it several times a second between them: narrow the offers first.
 */
export function wantedResourceSite(
  game: Game,
  player: Player,
  offers: readonly SiteOffer[] = resourceOffers(game, player),
): WantedSite | null {
  if (offers.length === 0) return null;
  const { min, max } = borderBoundingBox(game, player);
  const box = { minX: min.x, minY: min.y, maxX: max.x, maxY: max.y };
  // Drawn once a region with room is near its land: most nations have none.
  let tiles: TileRef[] | null = null;
  for (const { type, cost } of offers) {
    if (!boxMeetsRegion(game, type, box, NO_REGION)) continue;
    const full = fullResourceRegions(game, type, game.units(type), true);
    if (full.size > 0 && !boxMeetsRegion(game, type, box, full)) continue;
    // Its own seed: asking twice in a tick gives the same answer.
    tiles ??= randTerritoryTileArray(
      new PseudoRandom(game.ticks() * 1024 + player.smallID()),
      game,
      player,
      LAND_SAMPLES,
    );
    for (const tile of tiles) {
      const area = resourceAreaAt(game, type, tile);
      if (area < 0 || full.has(area)) continue;
      if (player.canBuild(type, tile, null, true) === false) continue;
      return { type, tile, cost };
    }
  }
  return null;
}
