import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { armyField } from "../game/ArmyField";
import { Game, Player } from "../game/Game";

/**
 * SovNation: the crumbs an invasion leaves behind. Land walled in on every
 * side falls by itself (PlayerExecution.removeClusters), but any contact
 * with water counted as a way out: an invaded country kept a dozen beaches
 * of a few tiles each, to be clicked one by one. A small piece, cut off
 * from the rest of its country and pressed between the invader and the
 * water, now falls too, unless its owner really holds it.
 */

/** The largest piece that falls by itself (as INSTANT_CONQUEST_TILES). */
export const LEFTOVER_MAX_TILES = 100;

/**
 * Troops standing on the piece that hold it, as a share of the invader's
 * whole army: a landing force waiting for its next move is no crumb.
 */
export const LEFTOVER_HELD_SHARE = 0.1;

/** Buildings that hold the piece they stand on. */
const HOLDING_UNITS = [UnitType.DefensePost, UnitType.CoastalBattery] as const;

/**
 * Who takes `tiles`, a whole 4-way piece of `owner`'s land other than its
 * main one, or null when it stays: next to free land or the edge of the
 * map, touching no invader, or held by its owner.
 *
 * An invader took more land from the owner lately than it lost to them, so
 * a colony in peacetime is safe, and so is the bridgehead of a landing on
 * someone who took nothing.
 */
export function leftoverCaptor(
  game: Game,
  owner: Player,
  tiles: readonly TileRef[],
): Player | null {
  if (tiles.length === 0 || tiles.length > LEFTOVER_MAX_TILES) return null;
  const map = game.map();
  const mine = owner.smallID();
  const nbuf: TileRef[] = [0, 0, 0, 0];
  /** Small id of each neighbour → length of the border shared with it. */
  const borders = new Map<number, number>();
  for (const tile of tiles) {
    if (map.isOnEdgeOfMap(tile)) return null;
    const n = map.neighbors4(tile, nbuf);
    for (let i = 0; i < n; i++) {
      const next = nbuf[i];
      const id = map.ownerID(next);
      if (id === mine) continue;
      if (id !== 0) {
        borders.set(id, (borders.get(id) ?? 0) + 1);
      } else if (
        map.isLand(next) &&
        !map.isImpassable(next) &&
        !map.hasFallout(next)
      ) {
        return null; // room to grow: not walled in
      }
    }
  }

  const captor = strongestInvader(game, owner, borders);
  if (captor === null || isHeld(game, owner, captor, tiles)) return null;
  return captor;
}

/** Of the invaders around the piece, the one attacking its owner hardest,
 * else the one with the longest border with the piece. */
function strongestInvader(
  game: Game,
  owner: Player,
  borders: ReadonlyMap<number, number>,
): Player | null {
  const ledger = game.conquests();
  const tick = game.ticks();
  const mine = owner.smallID();
  let best: Player | null = null;
  let bestTroops = 0;
  let bestBorder = 0;
  for (const [id, border] of borders) {
    if (
      ledger.recentTaken(mine, id, tick) <= ledger.recentTaken(id, mine, tick)
    ) {
      continue;
    }
    const other = game.playerBySmallID(id) as Player;
    if (!other.canAttackPlayer(owner)) continue;
    let troops = 0;
    for (const attack of other.outgoingAttacks()) {
      if (attack.target() === owner) troops += attack.troops();
    }
    if (
      best === null ||
      troops > bestTroops ||
      (troops === bestTroops && border > bestBorder)
    ) {
      best = other;
      bestTroops = troops;
      bestBorder = border;
    }
  }
  return best;
}

/**
 * Whether `owner`, down to its last tiles, lives on once `captor` took all
 * it can walk to: on an islet that it really holds, or that belongs to a
 * person, who may still come back from there. Otherwise the country falls
 * whole. Until then the game told its fall while it kept a rock at sea, and
 * its whole fleet with it.
 */
export function livesOnApart(
  game: Game,
  owner: Player,
  captor: Player,
): boolean {
  const map = game.map();
  const mine = owner.smallID();
  const nbuf: TileRef[] = [0, 0, 0, 0];
  const seen = new Set<TileRef>();
  for (const start of owner.tiles()) {
    if (seen.has(start)) continue;
    seen.add(start);
    const piece = [start];
    let reached = false;
    const visit = (next: TileRef) => {
      const id = map.ownerID(next);
      if (id === mine) {
        if (seen.has(next)) return;
        seen.add(next);
        piece.push(next);
      } else if (id !== 0 && !reached) {
        const other = game.playerBySmallID(id) as Player;
        reached = other === captor || !other.isFriendly(owner);
      }
    };
    for (let at = 0; at < piece.length; at++) {
      const n = map.neighbors4(piece[at], nbuf);
      for (let i = 0; i < n; i++) visit(nbuf[i]);
      for (const far of map.crossings(piece[at])) visit(far);
    }
    if (reached) continue;
    if (owner.type() === PlayerType.Human) return true;
    if (isHeld(game, owner, captor, piece)) return true;
  }
  return false;
}

/** Whether `owner` fights from the piece, fortified it, garrisons it with a
 * real army, or has a boat or a plane on its way there. */
export function isHeld(
  game: Game,
  owner: Player,
  captor: Player,
  tiles: readonly TileRef[],
): boolean {
  const piece = new Set(tiles);
  const map = game.map();
  const mine = owner.smallID();
  // A bridge joins it to the rest of the country.
  for (const tile of tiles) {
    for (const far of map.crossings(tile)) {
      if (map.ownerID(far) === mine && !piece.has(far)) return true;
    }
  }
  const nbuf: TileRef[] = [0, 0, 0, 0];
  for (const attack of owner.outgoingAttacks()) {
    const front = attack.borderTiles();
    for (const tile of tiles) {
      const n = map.neighbors4(tile, nbuf);
      for (let i = 0; i < n; i++) if (front.has(nbuf[i])) return true;
    }
  }
  if (owner.units(...HOLDING_UNITS).some((u) => piece.has(u.tile()))) {
    return true;
  }
  for (const ride of owner.units(
    UnitType.TransportShip,
    UnitType.TransportPlane,
  )) {
    const target = ride.targetTile();
    if (target !== undefined && piece.has(target)) return true;
  }
  const field = armyField(game);
  if (field === null) return false;
  field.ensureLand();
  const { rest, land } = field.field(owner);
  // A cell's troops are shared out over the owner's land in it.
  let troops = 0;
  for (const tile of tiles) {
    const cell = field.cellOf(tile);
    troops += (rest.get(cell) ?? 0) / Math.max(1, land.get(cell) ?? 1);
  }
  return troops >= captor.troops() * LEFTOVER_HELD_SHARE;
}
