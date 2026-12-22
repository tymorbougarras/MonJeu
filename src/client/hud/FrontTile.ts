import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import {
  isSharedBorder,
  nearestSharedBorderTile,
} from "@sovnation/engine-lib/game/Front";
import type { GameView, PlayerView } from "../view";

/**
 * SovNation: the tile an attack opens on. The engine looks for the shared
 * border near it only (Front.ts); past that, the attack left from the first
 * border tile it found, sometimes at the other end of the country.
 */

/** A tile of the invasion `attack`: a counter-attack goes there. */
export async function invasionTile(
  game: GameView,
  attack: AttackUpdate,
): Promise<TileRef | null> {
  try {
    const attacker = game.playerBySmallID(attack.attackerID) as PlayerView;
    const [found] = await attacker.attackClusteredPositions(attack.id);
    const at = found?.positions[0];
    return at === undefined ? null : game.ref(at.x, at.y);
  } catch (error) {
    console.warn("Failed to find the invasion:", error);
    return null;
  }
}

/**
 * Calls `attack` with the front of a click at `tile` on `target`'s land: the
 * click itself, or, deep inside, the shared border nearest to it. The
 * wilderness (null) keeps the click: pressed deep, it is taken all around.
 */
export function withFront(
  game: GameView,
  me: PlayerView,
  target: PlayerView | null,
  tile: TileRef,
  attack: (front: TileRef) => void,
): void {
  if (target === null) {
    attack(tile);
    return;
  }
  const map = game as unknown as GameMap;
  const mine = me.smallID();
  const theirs = target.smallID();
  if (nearestSharedBorderTile(map, mine, theirs, tile) !== null) {
    attack(tile);
    return;
  }
  void me
    .borderTiles()
    .then(({ borderTiles }) => {
      let best = tile;
      let bestD = Infinity;
      for (const t of borderTiles) {
        const d = game.euclideanDistSquared(t, tile);
        if (d < bestD && isSharedBorder(map, mine, theirs, t)) {
          best = t;
          bestD = d;
        }
      }
      return best;
    })
    .catch((error) => {
      console.warn("Failed to find the front:", error);
      return tile;
    })
    .then(attack);
}
