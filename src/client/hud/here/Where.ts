import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { atPlace, Gazetteer } from "../../story/Places";
import { storyLang } from "../../story/Words";
import type { GameView } from "../../view";

/** Beyond that many tiles (about 240 km) a city is not near. */
const NEAR_CITY = 25;
/** The same for an island or a cape, and for a sea around its middle. */
const NEAR_CAPE = 35;
const IN_SEA = 130;

const gazetteers = new WeakMap<GameView, Gazetteer>();

/** Water of the Earth that is no sea: a river, or a lake. */
export function isRiver(game: GameView, tile: TileRef): boolean {
  if (game.isLand(tile) || !game.config().polarClimate()) return false;
  const rivers = riversOf(game as unknown as GameMap);
  return rivers.isRiver(rivers.cellOf(tile));
}

/** A lake holds fewer tiles than this, or it is not told from a river. */
const LAKE = 500;
/** A river is at most so wide, in tiles. */
const BANKS = 5;

/** "river", "lake", or "inland" when it could be either. */
export function inlandWater(
  game: GameView,
  tile: TileRef,
): "river" | "lake" | "inland" {
  // The whole of it, when it is small.
  const seen = new Set<TileRef>([tile]);
  let [minX, maxX] = [game.x(tile), game.x(tile)];
  let [minY, maxY] = [game.y(tile), game.y(tile)];
  for (const at of seen) {
    if (seen.size >= LAKE) break;
    const [x, y] = [game.x(at), game.y(at)];
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
    for (const next of game.neighbors(at)) {
      if (!game.isLand(next)) seen.add(next);
    }
  }
  if (seen.size < LAKE) {
    const long = Math.max(maxX - minX, maxY - minY) + 1;
    return seen.size * 4 < long * long ? "river" : "lake";
  }
  const [x, y] = [game.x(tile), game.y(tile)];
  const run = (dx: number, dy: number): number => {
    let n = 0;
    while (n < BANKS) {
      const [nx, ny] = [x + dx * (n + 1), y + dy * (n + 1)];
      if (!game.isValidCoord(nx, ny) || game.isLand(game.ref(nx, ny))) break;
      n++;
    }
    return n;
  };
  const across = [
    run(-1, 0) + run(1, 0),
    run(0, -1) + run(0, 1),
    run(-1, -1) + run(1, 1),
    run(-1, 1) + run(1, -1),
  ];
  return Math.min(...across) < BANKS ? "river" : "inland";
}

/**
 * Where a tile is, in words: "près de Lyon", "en mer du Nord"; null when
 * nothing with a name is close, or on a map that is not the whole Earth.
 */
export function whereIs(game: GameView, tile: TileRef): string | null {
  if (!game.config().polarClimate()) return null;
  let names = gazetteers.get(game);
  if (names === undefined) {
    names = new Gazetteer(game.width(), game.height());
    gazetteers.set(game, names);
  }
  const sea = !game.isLand(tile) && !isRiver(game, tile);
  const { place, far } = names.nearest(game.x(tile), game.y(tile), sea);
  const said = atPlace(place, far, storyLang());
  if (!sea) return far <= NEAR_CITY ? said : null;
  const isPoint = /^(off|near|au large|près) /.test(said);
  return far <= (isPoint ? NEAR_CAPE : IN_SEA) ? said : null;
}
