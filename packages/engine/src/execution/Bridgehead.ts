import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, Tick } from "@sovnation/engine-api/game/GameTypes";
import type { Game, Player } from "../game/Game";
import { isHeld } from "./Leftovers";

/**
 * SovNation: a zone seized by an airlift, behind the lines. Land walled in
 * on every side falls to its neighbours by itself (PlayerExecution), and a
 * drop zone starts out walled in: it vanished within two seconds, before its
 * paratroopers could do anything. It now stands for a while, then for as
 * long as its owner really holds it. The enemy can attack it all along.
 */
export interface Bridgehead {
  /** The drop point. */
  tile: TileRef;
  /** The last landing there. */
  since: Tick;
  /** The last time it kept its land from falling. */
  heldAt: Tick;
}

/** How long a bridgehead stands whatever surrounds it (60 s). */
export const BRIDGEHEAD_TICKS = 600;

/** Land this close (tiles) to the drop point belongs to the bridgehead. */
export const BRIDGEHEAD_REACH = 8;

function isFresh(bridgehead: Bridgehead, tick: Tick): boolean {
  return tick - bridgehead.since < BRIDGEHEAD_TICKS;
}

/** A plane of `owner` landed at `tile`: a new bridgehead, or fresh troops
 * for the one already there. */
export function openBridgehead(game: Game, owner: Player, tile: TileRef): void {
  const now = game.ticks();
  const near = owner.bridgeheads.find(
    (b) =>
      game.euclideanDistSquared(b.tile, tile) <= BRIDGEHEAD_REACH ** 2 &&
      game.owner(b.tile) === owner,
  );
  if (near !== undefined) {
    near.since = now;
    return;
  }
  owner.bridgeheads.push({ tile, since: now, heldAt: now });
  game.displayMessage(
    "events_display.bridgehead_opened",
    MessageType.CAPTURED_ENEMY_UNIT,
    owner.id(),
    undefined,
    { seconds: BRIDGEHEAD_TICKS / 10 },
  );
}

/**
 * Whether a bridgehead keeps `tiles`, a whole piece of `owner`'s land walled
 * in on every side, from falling to `captor`: any piece for
 * BRIDGEHEAD_TICKS, then one its owner holds (see Leftovers.isHeld). When it
 * says no, the bridgehead is over: the caller hands the land over.
 */
export function bridgeheadStands(
  game: Game,
  owner: Player,
  captor: Player,
  tiles: readonly TileRef[],
): boolean {
  const now = game.ticks();
  const reach = BRIDGEHEAD_REACH ** 2;
  const here = owner.bridgeheads.filter((b) =>
    tiles.some((t) => game.euclideanDistSquared(b.tile, t) <= reach),
  );
  if (here.length === 0) return false;
  if (
    !here.some((b) => isFresh(b, now)) &&
    !isHeld(game, owner, captor, tiles)
  ) {
    owner.bridgeheads = owner.bridgeheads.filter((b) => !here.includes(b));
    game.displayMessage(
      "events_display.bridgehead_lost",
      MessageType.ATTACK_CANCELLED,
      owner.id(),
    );
    return false;
  }
  for (const b of here) b.heldAt = now;
  return true;
}

/** Forgets the bridgeheads past their time that no longer hold anything:
 * lost, or joined up with the rest of the country. */
export function forgetBridgeheads(game: Game, owner: Player): void {
  if (owner.bridgeheads.length === 0) return;
  const now = game.ticks();
  owner.bridgeheads = owner.bridgeheads.filter(
    (b) => isFresh(b, now) || b.heldAt === now,
  );
}
