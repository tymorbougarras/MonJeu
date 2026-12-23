import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  addHit,
  BOMB_RADIUS,
  BOMB_TROOP_CAP,
  BOMB_TROOP_SHARE,
  Harm,
  hitsToText,
  isCoastal,
  MISSILE_TROOP_CAP,
  MISSILE_TROOP_SHARE,
  shelterLeft,
  STRIKE_KNOCKOUT_TICKS,
  STRIKE_MAX_SHARE,
  type StrikeHits,
} from "@sovnation/engine-lib/game/StrikeRules";
import { armyField } from "../../game/ArmyField";
import type { Game, Player, Unit } from "../../game/Game";
import { isWalledCoast } from "../CoastalBatteryExecution";

/**
 * SovNation: what a submarine's missile and a bomber's bomb do on the ground,
 * and which buildings they go for (rules: engine-lib/game/StrikeRules.ts).
 */

/** What a strike did, for its report. */
export interface StrikeToll {
  hits: StrikeHits;
  troops: number;
}

export function noToll(): StrikeToll {
  return { hits: new Map(), troops: 0 };
}

/** A strike's toll for its report. EventsDisplay writes the figures: it adds up
 *  the bombs of a wing, and several may fall on the same building. */
export function tollParams(toll: StrikeToll) {
  return { hits: hitsToText(toll.hits), lost: toll.troops };
}

/** Tells both sides, when a person leads them, what bombs of `by` did to
 *  `victim`. EventsDisplay makes one line of a wing's, or of a salvo's. */
export function reportBombs(
  mg: Game,
  by: Player,
  victim: Player,
  toll: StrikeToll,
  tile: TileRef,
): void {
  if (by === victim) return;
  const params = tollParams(toll);
  if (by.type() === PlayerType.Human) {
    mg.displayMessage(
      "events_display.bomb_report",
      MessageType.CAPTURED_ENEMY_UNIT,
      by.id(),
      undefined,
      { ...params, name: victim.displayName() },
      undefined,
      victim.id(),
      tile,
    );
  }
  if (victim.type() === PlayerType.Human) {
    mg.displayMessage(
      "events_display.bomb_suffered",
      MessageType.UNIT_DESTROYED,
      victim.id(),
      undefined,
      { ...params, name: by.displayName() },
      undefined,
      by.id(),
      tile,
    );
  }
}

/** The country `attacker` may strike at `tile`, or null. */
export function strikeTarget(
  mg: Game,
  attacker: Player,
  tile: TileRef,
): Player | null {
  if (!mg.isValidRef(tile) || !mg.isLand(tile)) return null;
  const owner = mg.owner(tile);
  if (!owner.isPlayer() || owner === attacker) return null;
  return attacker.canAttackPlayer(owner as Player) ? (owner as Player) : null;
}

/** Holes that far apart in the ice meet (each is BOMB_RADIUS wide). */
const ICE_SPACING = 9;

/**
 * SovNation: where the next bombs of a strike on the ice at `tile` fall: side
 * by side, the closest to it first, so that together they open a wide way.
 */
export function iceTargets(mg: Game, tile: TileRef, count: number): TileRef[] {
  const spots: { dx: number; dy: number; d: number }[] = [];
  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      const dx = Math.floor((col + row / 2) * ICE_SPACING);
      const dy = row * (ICE_SPACING - 1);
      spots.push({ dx, dy, d: dx * dx + dy * dy });
    }
  }
  spots.sort((a, b) => a.d - b.d || a.dy - b.dy || a.dx - b.dx);
  const out: TileRef[] = [];
  for (const { dx, dy } of spots) {
    if (out.length >= count) break;
    const x = mg.x(tile) + dx;
    const y = mg.y(tile) + dy;
    if (!mg.isValidCoord(x, y)) continue;
    const at = mg.ref(x, y);
    if (mg.isSolidIce(at)) out.push(at);
  }
  while (out.length < count) out.push(tile);
  return out;
}

/** Hit lately and back in service: left alone for a while. */
export function isSheltered(mg: Game, building: Unit): boolean {
  return shelterLeft(building.struckEnd(), mg.ticks()) > 0;
}

/**
 * The buildings of `victim` a strike on `tile` goes for, nearest first, at
 * most STRIKE_MAX_SHARE of what the country has (two for a small one).
 */
export function strikeTargets(
  mg: Game,
  victim: Player,
  tile: TileRef,
  spread: number,
  coastOnly: boolean,
): Unit[] {
  const buildings = victim.units(Structures.types).filter((u) => u.isActive());
  const most = Math.max(2, Math.floor(buildings.length * STRIKE_MAX_SHARE));
  const near = buildings
    .map((unit) => ({ unit, d: mg.euclideanDistSquared(unit.tile(), tile) }))
    .filter(({ unit, d }) => d <= spread * spread && !isSheltered(mg, unit))
    .sort((a, b) => a.d - b.d || a.unit.id() - b.unit.id());
  const out: Unit[] = [];
  for (const { unit } of near) {
    if (out.length >= most) break;
    if (coastOnly && !isCoastal(mg, unit.tile())) continue;
    out.push(unit);
  }
  return out;
}

/**
 * Stops `building`; if it is stopped already, it loses a level instead,
 * unless a coastal battery shields it or it is its country's last city.
 */
function hitBuilding(
  mg: Game,
  by: Player,
  building: Unit,
  hard: boolean,
  toll: StrikeToll,
): void {
  if (isSheltered(mg, building)) return;
  const owner = building.owner();
  // Only switched off by an EMP missile: it still has to be stopped, and has
  // all its levels to lose.
  const switchedOff = building.isDisabled();
  const wasStopped = building.isUnderConstruction() && !switchedOff;
  const stopped = !building.isConverting() || switchedOff;
  building.knockOut(STRIKE_KNOCKOUT_TICKS);
  if (stopped) addHit(toll.hits, building.id(), Harm.Stopped);
  if (!wasStopped && !hard) return;
  if (isLastCity(owner, building)) return;
  if (isWalledCoast(mg, owner, building.tile())) return;
  building.decreaseLevel(by);
  addHit(
    toll.hits,
    building.id(),
    building.isActive() ? Harm.Broken : Harm.Razed,
  );
}

function isLastCity(owner: Player, building: Unit): boolean {
  return (
    building.type() === UnitType.City &&
    building.level() <= 1 &&
    owner.units(UnitType.City).length <= 1
  );
}

/** Kills part of the soldiers around `tile`, whatever they do there; returns
 *  how many. */
function killTroops(
  mg: Game,
  victim: Player,
  tile: TileRef,
  share: number,
  cap: number,
): number {
  const field = armyField(mg);
  const here =
    field !== null
      ? field.standingNear(victim, field.cellOf(tile), 1)
      : (victim.troops() / Math.max(1, victim.numTilesOwned())) * 400;
  const dead = Math.min(here * share, victim.troops() * cap);
  if (field === null) return victim.removeTroops(dead);
  return Math.floor(field.strikeNear(victim, tile, dead));
}

/** A cruise missile falls on `tile`, aimed at `building` if it had one. */
export function missileImpact(
  mg: Game,
  by: Player,
  tile: TileRef,
  building: Unit | null,
  toll: StrikeToll,
): void {
  mg.breakIce(tile, BOMB_RADIUS, UnitType.CruiseMissile);
  const victim = strikeTarget(mg, by, tile);
  if (victim === null) return;
  toll.troops += killTroops(
    mg,
    victim,
    tile,
    MISSILE_TROOP_SHARE,
    MISSILE_TROOP_CAP,
  );
  if (building !== null && building.isActive() && building.owner() === victim) {
    hitBuilding(mg, by, building, false, toll);
  }
}

/** A bomber drops its load on `tile`: a level gone, its neighbours stopped. */
export function bombImpact(
  mg: Game,
  by: Player,
  tile: TileRef,
  building: Unit | null,
  toll: StrikeToll,
): void {
  mg.breakIce(tile, BOMB_RADIUS, UnitType.Bomber);
  const victim = strikeTarget(mg, by, tile);
  if (victim === null) return;
  toll.troops += killTroops(mg, victim, tile, BOMB_TROOP_SHARE, BOMB_TROOP_CAP);
  if (building !== null && building.isActive() && building.owner() === victim) {
    hitBuilding(mg, by, building, true, toll);
  }
  for (const near of victim.units(Structures.types)) {
    if (near === building || !near.isActive()) continue;
    if (near.isConverting() && !near.isDisabled()) continue;
    if (
      mg.euclideanDistSquared(near.tile(), tile) <= BOMB_RADIUS * BOMB_RADIUS &&
      !isSheltered(mg, near)
    ) {
      near.knockOut(STRIKE_KNOCKOUT_TICKS);
      addHit(toll.hits, near.id(), Harm.Stopped);
    }
  }
}

/** Being struck sours relations, as an attack does. */
export function resentStrike(victim: Player, attacker: Player): void {
  victim.updateRelation(attacker, -60);
}
