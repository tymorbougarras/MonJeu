import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Game, Player } from "./Game";

/**
 * SovNation: a country's shores, in the order of its border. A computer
 * country that plans a landing asks for its own a hundred times in a tick,
 * and the search for the way there works out the same from the same list each
 * time: it gets the very same one, for as long as neither its land nor the
 * water moved, and a new one after. To read, never to change: the searches
 * tell a list by itself, not by what is in it (MiniMapTransformer).
 */
interface Shores {
  readonly tiles: number;
  readonly terrain: number;
  readonly all: readonly TileRef[];
  /** The versions of the map's water and of its routes the next was read at. */
  water: number;
  routes: number;
  byWater: Map<number, TileRef[]> | null;
}
const kept = new WeakMap<Player, Shores>();
const NO_SHORE: readonly TileRef[] = [];

function shores(game: Game, player: Player): Shores {
  const map = game.map();
  const tiles = player.tileChangeVersion();
  const terrain = map.terrainVersion();
  const known = kept.get(player);
  if (known?.tiles === tiles && known.terrain === terrain) return known;
  const all: TileRef[] = [];
  player.borderTiles().forEach((t) => {
    if (map.isShore(t)) all.push(t);
  });
  const read = { tiles, terrain, all, water: -1, routes: -1, byWater: null };
  kept.set(player, read);
  return read;
}

/** Its border tiles beside water. */
export function shoresOf(game: Game, player: Player): readonly TileRef[] {
  return shores(game, player).all;
}

/** The waters it has a shore on, each with these shores. */
export function shoresByWater(
  game: Game,
  player: Player,
): ReadonlyMap<number, readonly TileRef[]> {
  const read = shores(game, player);
  const water = game.map().waterVersion();
  const routes = game.waterGraphVersion();
  if (read.byWater !== null && read.water === water && read.routes === routes) {
    return read.byWater;
  }
  const byWater = new Map<number, TileRef[]>();
  for (const t of read.all) {
    const component = game.getWaterComponent(t);
    if (component === null) continue;
    const there = byWater.get(component);
    if (there === undefined) byWater.set(component, [t]);
    else there.push(t);
  }
  read.byWater = byWater;
  read.water = water;
  read.routes = routes;
  return byWater;
}

/** Its shores on the water a boat sails to `target`. */
export function shoresTowards(
  game: Game,
  player: Player,
  target: TileRef,
): readonly TileRef[] {
  const water = game.getWaterComponent(target);
  if (water === null) return NO_SHORE;
  return shoresByWater(game, player).get(water) ?? NO_SHORE;
}
