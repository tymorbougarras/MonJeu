import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  TerraNullius,
  Tick,
} from "@sovnation/engine-api/game/GameTypes";
import { returnTroopsAt } from "../game/ArmyField";
import type { Game, Player } from "../game/Game";
import { AttackExecution } from "./AttackExecution";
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

/** Boats or planes of one attack come down this close in space and time. */
const SAME_ATTACK_TILES = 60;
const SAME_ATTACK_TICKS = 150;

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
  // One attack opens several side by side: its owner is told once.
  const told = owner.bridgeheads.some(
    (b) =>
      now - b.since < SAME_ATTACK_TICKS &&
      game.euclideanDistSquared(b.tile, tile) <= SAME_ATTACK_TILES ** 2,
  );
  owner.bridgeheads.push({ tile, since: now, heldAt: now });
  if (told) return;
  game.displayMessage(
    "events_display.bridgehead_opened",
    MessageType.CAPTURED_ENEMY_UNIT,
    owner.id(),
    undefined,
    { seconds: BRIDGEHEAD_TICKS / 10 },
    undefined,
    undefined,
    tile,
  );
}

/**
 * Troops of `owner` land at `dst`, on `target`'s land: they seize the ground
 * within `radius` at once, `most` tiles of it, the closest ones; `hold` (a
 * share) of them digs in there, so the foothold stands while the others
 * attack from its edge.
 */
export function seizeZone(
  game: Game,
  owner: Player,
  target: Player | TerraNullius,
  dst: TileRef,
  troops: number,
  radius: number,
  hold: number,
  most = Infinity,
): void {
  if (game.owner(dst) !== owner) owner.conquer(dst);
  const ground: TileRef[] = [];
  const x0 = game.x(dst);
  const y0 = game.y(dst);
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const x = x0 + dx;
      const y = y0 + dy;
      if (!game.isValidCoord(x, y)) continue;
      const t = game.ref(x, y);
      if (!game.isLand(t) || game.isImpassable(t)) continue;
      if (game.owner(t) === target) ground.push(t);
    }
  }
  if (ground.length >= most) {
    const far = (t: TileRef) => game.euclideanDistSquared(dst, t);
    ground.sort((a, b) => far(a) - far(b) || a - b);
    ground.length = Math.max(0, Math.floor(most) - 1);
  }
  for (const t of ground) owner.conquer(t);
  const zone = [dst, ...ground];
  if (target.isPlayer()) openBridgehead(game, owner, dst);
  const staying = Math.floor(troops * hold);
  returnTroopsAt(game, owner, dst, staying, true);
  // The others attack from the edge of the zone (its middle no longer
  // touches the target's land).
  const edge =
    zone.find((t) => game.neighbors(t).some((n) => game.owner(n) === target)) ??
    dst;
  game.addExecution(
    new AttackExecution(troops - staying, owner, target.id(), edge, false),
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
      undefined,
      undefined,
      undefined,
      undefined,
      here[0].tile,
    );
    return false;
  }
  for (const b of here) b.heldAt = now;
  return true;
}

/** Forgets the bridgeheads past their time that no longer hold anything:
 * lost, or joined up with the rest of the country. During a peace nobody
 * around takes them, so nothing asks whether they hold: they are kept until
 * the war is on again. */
export function forgetBridgeheads(game: Game, owner: Player): void {
  if (owner.bridgeheads.length === 0) return;
  const now = game.ticks();
  const isAtPeace = game.wars().peacesOf(owner).length > 0;
  owner.bridgeheads = owner.bridgeheads.filter(
    (b) =>
      isFresh(b, now) ||
      b.heldAt === now ||
      (isAtPeace && game.owner(b.tile) === owner),
  );
}
