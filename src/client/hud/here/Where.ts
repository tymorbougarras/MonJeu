import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { atPlace, Gazetteer } from "../../story/Places";
import { storyLang } from "../../story/Words";
import type { GameView } from "../../view";

/** Beyond that many tiles (about 240 km) a city is not near. */
const NEAR_CITY = 25;
/** The same for an island or a cape, and for a sea around its middle. */
const NEAR_CAPE = 35;
const IN_SEA = 130;

const gazetteers = new WeakMap<GameView, Gazetteer>();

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
  const sea = !game.isLand(tile);
  const { place, far } = names.nearest(game.x(tile), game.y(tile), sea);
  const said = atPlace(place, far, storyLang());
  if (!sea) return far <= NEAR_CITY ? said : null;
  const isPoint = /^(off|near|au large|près) /.test(said);
  return far <= (isPoint ? NEAR_CAPE : IN_SEA) ? said : null;
}
