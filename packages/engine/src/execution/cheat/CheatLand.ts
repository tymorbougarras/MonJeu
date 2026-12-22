import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BridgeBlock,
  Nation,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameID } from "@sovnation/engine-api/Schemas";
import { bankToCross } from "@sovnation/engine-lib/game/BridgeRules";
import { bridgeAim, bridgeJudge } from "../../game/Bridges";
import type { Game, Player, Unit } from "../../game/Game";
import { BRIDGEHEAD_REACH } from "../Bridgehead";
import { structureExecution } from "../ConstructionExecution";
import { NationExecution } from "../NationExecution";
import { PlayerExecution } from "../PlayerExecution";

/**
 * SovNation: the ground work of the test panel's orders: land handed over,
 * countries brought back, buildings set down. Everything goes through the
 * game's own methods, so what follows is an ordinary game.
 */

/** Land given somewhere stands this long, even walled in (ten hours). */
const GIFT_TICKS = 10 * 60 * 600;
/** Free land taken in one go by the "whole" brush, at most. */
const WHOLE_MAX = 80_000;
/** Land around a building set down in someone else's country. */
const PLOT_RADIUS = 5;

/** Land that can have an owner. */
export function isLandToTake(mg: Game, tile: TileRef): boolean {
  return mg.isLand(tile) && !mg.isImpassable(tile);
}

/** The tile nearest `tile` that `fits`, within `radius` (square rings). */
export function nearestTile(
  mg: Game,
  tile: TileRef,
  radius: number,
  fits: (t: TileRef) => boolean,
): TileRef | null {
  const x0 = mg.x(tile);
  const y0 = mg.y(tile);
  for (let r = 0; r <= radius; r++) {
    let best: TileRef | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      const edge = dy === -r || dy === r;
      for (let dx = -r; dx <= r; dx += edge || r === 0 ? 1 : 2 * r) {
        if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
        const t = mg.ref(x0 + dx, y0 + dy);
        const d = dx * dx + dy * dy;
        if (d < bestD && fits(t)) {
          best = t;
          bestD = d;
        }
      }
    }
    if (best !== null) return best;
  }
  return null;
}

function disc(mg: Game, tile: TileRef, radius: number): TileRef[] {
  const x0 = mg.x(tile);
  const y0 = mg.y(tile);
  const out: TileRef[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = mg.ref(x0 + dx, y0 + dy);
      if (isLandToTake(mg, t)) out.push(t);
    }
  }
  return out;
}

/** The whole country under `tile`, or the free land in one piece there. */
function wholeAt(mg: Game, tile: TileRef): TileRef[] {
  const owner = mg.owner(tile);
  if (owner.isPlayer()) return [...(owner as Player).tiles()];
  const out: TileRef[] = [tile];
  const seen = new Set<TileRef>(out);
  for (let i = 0; i < out.length && out.length < WHOLE_MAX; i++) {
    mg.forEachNeighbor(out[i], (n) => {
      if (seen.has(n) || mg.hasOwner(n) || !isLandToTake(mg, n)) return;
      seen.add(n);
      out.push(n);
    });
  }
  return out;
}

/** Gives `owner` the land around `tile` (null: to nobody). How many tiles. */
export function paint(
  mg: Game,
  owner: Player | null,
  tile: TileRef,
  radius: number,
  whole: boolean,
): number {
  if (whole && !isLandToTake(mg, tile)) return 0;
  const tiles = whole ? wholeAt(mg, tile) : disc(mg, tile, radius);
  let changed = 0;
  for (const t of tiles) {
    const previous = mg.owner(t);
    if (owner === null) {
      if (!previous.isPlayer()) continue;
      (previous as Player).relinquish(t);
    } else {
      if (previous === owner) continue;
      owner.conquer(t);
    }
    changed++;
  }
  if (owner !== null && changed > 0) holdLand(mg, owner, tile);
  return changed;
}

/**
 * Keeps land handed over from falling to whoever surrounds it, as land
 * walled in does: it stands like the drop zone of an airlift.
 */
export function holdLand(mg: Game, owner: Player, tile: TileRef): void {
  const here = nearestTile(
    mg,
    tile,
    BRIDGEHEAD_REACH,
    (t) => mg.owner(t) === owner,
  );
  if (here === null) return;
  const since = mg.ticks() + GIFT_TICKS;
  const reach = BRIDGEHEAD_REACH * BRIDGEHEAD_REACH;
  const near = owner.bridgeheads.find(
    (b) => mg.euclideanDistSquared(b.tile, here) <= reach,
  );
  if (near !== undefined) near.since = since;
  else owner.bridgeheads.push({ tile: here, since, heldAt: mg.ticks() });
}

/**
 * Puts a country with land back into the running of the game: one that had
 * died, or never started, has neither an economy nor a mind any more.
 */
export function wake(mg: Game, player: Player, gameID: GameID): void {
  if (!player.isAlive()) return;
  if (!player.hasSpawned()) {
    const [first] = player.tiles();
    player.setSpawnTile(first);
  }
  const running = mg
    .executions()
    .some((e) => e instanceof PlayerExecution && e.isFor(player));
  if (!running) mg.addExecution(new PlayerExecution(player));
  if (player.type() !== PlayerType.Nation || nationExecution(mg, player)) {
    return;
  }
  mg.addExecution(new NationExecution(gameID, nationOf(mg, player)));
}

export function nationExecution(
  mg: Game,
  player: Player,
): NationExecution | null {
  for (const e of mg.executions()) {
    if (
      e instanceof NationExecution &&
      e.isActive() &&
      e.playerID() === player.id()
    ) {
      return e;
    }
  }
  return null;
}

/** The game's own record of a nation, or one made for `player`. */
export function nationOf(mg: Game, player: Player): Nation {
  return (
    mg.nations().find((n) => n.playerInfo.id === player.id()) ??
    new Nation(undefined, player.info())
  );
}

/**
 * Sets down a finished bridge for a click at `tile`: from a bank of the
 * country's own, or, when none leads across there, from one that it is given.
 * Returns why there can be none.
 */
export function setBridge(
  mg: Game,
  player: Player,
  tile: TileRef,
): BridgeBlock | null {
  let { near, far, block } = bridgeAim(mg, player, tile);
  if (block === "no_bank" || block === "too_wide") {
    const judge = bridgeJudge(mg, player);
    const site = bankToCross(
      mg.map(),
      tile,
      (far) => mg.owner(far) !== player && judge(far) === null,
    );
    if (site === null) return block;
    for (const t of bankAround(mg, site.near)) {
      if (mg.owner(t) !== player) player.conquer(t);
    }
    holdLand(mg, player, site.near);
    ({ near, far, block } = bridgeAim(mg, player, site.near));
  }
  if (near === null || far === null) return block;
  const unit = player.buildUnit(
    UnitType.MilitaryBridge,
    near,
    { targetTile: far },
    true,
  );
  mg.addExecution(structureExecution(unit));
  return null;
}

/** The land around `bank` on its own side of the water. */
function bankAround(mg: Game, bank: TileRef): TileRef[] {
  const out = [bank];
  const seen = new Set(out);
  for (const t of out) {
    mg.forEachNeighbor(t, (n) => {
      if (seen.has(n) || !isLandToTake(mg, n)) return;
      if (mg.euclideanDistSquared(n, bank) > PLOT_RADIUS * PLOT_RADIUS) return;
      seen.add(n);
      out.push(n);
    });
  }
  return out;
}

/** The building on `tile`, finished or not. */
export function buildingAt(mg: Game, tile: TileRef): Unit | null {
  return (
    mg.nearbyUnits(tile, 0, Structures.types, undefined, true)[0]?.unit ?? null
  );
}

/**
 * Sets down a finished building of `player` on `tile`, free, on land it is
 * given if need be. Null when something else stands there.
 */
export function setDown(
  mg: Game,
  player: Player,
  type: UnitType,
  tile: TileRef,
  level: number,
): Unit | null {
  const there = buildingAt(mg, tile);
  if (there !== null) {
    if (there.type() !== type || there.owner() !== player) return null;
    if (mg.unitInfo(type).upgradable) there.placeAtLevel(there.level() + level);
    return there;
  }
  if (mg.owner(tile) !== player) paint(mg, player, tile, PLOT_RADIUS, false);
  const unit = player.buildUnit(type, tile, {}, true);
  if (level > 1 && mg.unitInfo(type).upgradable) unit.placeAtLevel(level);
  mg.addExecution(structureExecution(unit));
  return unit;
}

/** Whether `type` stands on a shore. */
export function standsOnShore(type: UnitType): boolean {
  return (
    type === UnitType.Port ||
    type === UnitType.CoastalBattery ||
    type === UnitType.Fishery
  );
}
