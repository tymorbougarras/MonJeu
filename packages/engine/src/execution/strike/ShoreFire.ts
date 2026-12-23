import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  COASTAL_STRIP_WIDTH,
  coastalBatteryRange,
} from "@sovnation/engine-lib/game/CoastalBattery";
import {
  COAST_GUNS,
  GUN_HOLD_TICKS,
  isShipInService,
  SEA_FIRE_RANGE,
  SHIP_OUTAGE_MAX_SHARE,
  shipWeight,
  shellsNeeded,
  SHORE_TARGETS,
} from "@sovnation/engine-lib/game/SeaRules";
import { STRIKE_KNOCKOUT_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import { fightingFront, toFrontSquared } from "../../game/FightingFront";
import type { Game, Player, Unit } from "../../game/Game";
import { areFoesAtSea } from "../utils/NavalCombat";
import { isSheltered } from "./Strike";

/**
 * SovNation: what warships do to the land. With no enemy ship to fight, each
 * shells one building of a country at war within SEA_FIRE_RANGE, and the
 * shells of several add up. A gun (coastal battery, defence post, SAM
 * launcher) is silent for as long as it is shelled. Anything else stops for a
 * while and is then left alone, like after any strike. Nothing is destroyed,
 * nobody is killed, and never more than a quarter of a country is out of
 * service.
 */

const SHORE_RANK = new Map(SHORE_TARGETS.map((type, i) => [type, i]));
/** A gun held silent is shelled again when this little is left of it. */
const RENEW_TICKS = 50;
const BUILDINGS = Structures.types.filter((type) => !COAST_GUNS.has(type));

/**
 * The building that `ship` shells, or null: the guns first, then what matters
 * the most, the closest to the fighting on land.
 */
export function shoreTarget(
  mg: Game,
  ship: Unit,
  /** An order sent it there: it fires at guns even alone. */
  isOrdered = false,
): Unit | null {
  const owner = ship.owner();
  if (mg.wars().enemiesOf(owner).length === 0) return null;
  const guns: Unit[] = [];
  let best: Unit | null = null;
  let bestRank = Infinity;
  let bestD = Infinity;
  const atLimit = new Map<Player, boolean>();
  for (const { unit } of mg.nearbyUnits(
    ship.tile(),
    SEA_FIRE_RANGE,
    SHORE_TARGETS,
    undefined,
    true,
  )) {
    if (!unit.isActive()) continue;
    const foe = unit.owner();
    if (foe.type() === PlayerType.Bot || !areFoesAtSea(mg, owner, foe)) {
      continue;
    }
    const type = unit.type();
    if (type === UnitType.CoastalBattery && !unit.isUnderConstruction()) {
      guns.push(unit);
    }
    const rank = SHORE_RANK.get(type)!;
    if (rank > bestRank || !isWorthAShell(mg, unit)) continue;
    const front = fightingFront(mg, owner, foe);
    const d =
      front.length > 0
        ? toFrontSquared(mg, front, unit.tile())
        : mg.euclideanDistSquared(ship.tile(), unit.tile());
    // A post only matters where soldiers fight.
    if (
      type === UnitType.DefensePost &&
      (front.length === 0 || d > SEA_FIRE_RANGE * SEA_FIRE_RANGE)
    ) {
      continue;
    }
    if (
      rank === bestRank &&
      (d > bestD || (d === bestD && unit.id() > best!.id()))
    ) {
      continue;
    }
    if (!COAST_GUNS.has(type)) {
      let isFull = atLimit.get(foe);
      if (isFull === undefined) {
        isFull = isAtLimit(foe);
        atLimit.set(foe, isFull);
      }
      if (isFull) continue;
    }
    best = unit;
    bestRank = rank;
    bestD = d;
  }
  if (best === null || isOrdered || guns.length === 0) return best;
  // Alone against a battery it would only be sunk: two at least for each.
  return shipsAround(mg, ship) >= guns.length * 2 ? best : null;
}

/** Whether a shell on that building would do anything now. */
function isWorthAShell(mg: Game, building: Unit): boolean {
  if (COAST_GUNS.has(building.type())) {
    return building.isDisabled()
      ? building.disabledEnd() - mg.ticks() <= RENEW_TICKS
      : !building.isUnderConstruction();
  }
  return !building.isUnderConstruction() && !isSheltered(mg, building);
}

/** Whether as much of `victim` as may be is out of service already. */
function isAtLimit(victim: Player): boolean {
  let all = 0;
  let out = 0;
  for (const building of victim.units(BUILDINGS)) {
    all++;
    if (building.isConverting()) out++;
  }
  return out >= Math.max(1, Math.floor(all * SHIP_OUTAGE_MAX_SHARE));
}

/** The weight of its owner's ships around it, itself included. */
function shipsAround(mg: Game, ship: Unit): number {
  const owner = ship.owner();
  let weight = 0;
  for (const { unit } of mg.nearbyUnits(ship.tile(), SEA_FIRE_RANGE, [
    UnitType.Warship,
    UnitType.AircraftCarrier,
  ])) {
    if (unit.owner() !== owner || !isShipInService(unit)) continue;
    weight += shipWeight(unit.type());
  }
  return weight;
}

/** A warship's shell falls on `building`. */
export function shellBuilding(mg: Game, building: Unit): void {
  if (!building.isActive()) return;
  const type = building.type();
  const isGun = COAST_GUNS.has(type);
  if (
    isGun
      ? building.isUnderConstruction() && !building.isDisabled()
      : building.isUnderConstruction() || isSheltered(mg, building)
  ) {
    return;
  }
  if (building.noteShoreShell() < shellsNeeded(type, building.level())) return;
  if (isGun) {
    building.disable(GUN_HOLD_TICKS);
  } else if (!isAtLimit(building.owner())) {
    building.knockOut(STRIKE_KNOCKOUT_TICKS);
    building.forgetShoreShells();
  }
}

/** Whether `battery` reaches a ship at `tile` that shells the land. */
export function reachesBack(mg: Game, battery: Unit, tile: TileRef): boolean {
  const reach = coastalBatteryRange(battery.level()) + COASTAL_STRIP_WIDTH;
  return mg.euclideanDistSquared(battery.tile(), tile) <= reach * reach;
}
