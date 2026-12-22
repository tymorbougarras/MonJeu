import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { themeProvider } from "../theme/ThemeProvider";
import type { GameView, PlayerView } from "../view";

/** Nations this close to your spawn (in tiles) count as neighbours. */
const NEAR_TILES = 350;
/** At most this many of the nearest ones. */
const NEIGHBOURS = 8;

/**
 * SovNation (15 Dec 2026 overhaul): once you have spawned, a colour that
 * looks like a neighbour's is swapped for the vivid pair colour farthest
 * from the nations around you (Tymor: the auto colour could sit next to a
 * near-identical one). Only for a human with no country and no colour of
 * their own, outside teams, in a solo game: between friends everyone must see
 * the same colours ("the green one attacks me"). Returns true when your colour changed: the
 * caller refreshes the palette.
 */
export function keepAwayFromNeighbours(
  game: GameView,
  me: PlayerView,
): boolean {
  if (me.team() !== null) return false;
  if (me.cosmetics?.flag || me.cosmetics?.color) return false;
  if (game.config().gameConfig().gameType !== GameType.Singleplayer) {
    return false;
  }
  const home = me.nameLocation();
  if (!home) return false;
  const near = game
    .playerViews()
    .filter((p) => p !== me && p.isAlive() && p.numTilesOwned() > 0)
    .map((p) => {
      const at = p.nameLocation();
      return { p, d: at ? Math.hypot(at.x - home.x, at.y - home.y) : Infinity };
    })
    .filter(({ d }) => d <= NEAR_TILES)
    .sort((a, b) => a.d - b.d)
    .slice(0, NEIGHBOURS)
    .map(({ p }) => p.territoryColor());
  const theme = themeProvider.current();
  if (!theme.pinHumanColor?.(me.id(), near)) return false;
  me.refreshColors();
  return true;
}
