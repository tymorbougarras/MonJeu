import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GUN_HOLD_TICKS,
  SIEGE_CYCLE_TICKS,
  SIEGE_SHOWS_TICKS,
  SIEGE_TICKS,
  SUB_CLOSE_RANGE,
  submarinesNeeded,
} from "@sovnation/engine-lib/game/SeaRules";
import { missionOf } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { areFoesAtSea } from "./NavalCombat";

/**
 * SovNation: what a submarine does to the coast of a country at war with its
 * own. Off a port, it closes it: nothing sails from there or is mended there,
 * no ship is built there. Off a coastal gun that its mission sent it to, it
 * silences it. Nothing is destroyed: the building is out of service for as
 * long as the submarine stays, and a little longer. One submarine holds one
 * building, and shows itself three seconds in ten: a destroyer drives it off.
 */

/** It looks around itself this often (ticks). */
export const SIEGE_CHECK_TICKS = 10;
/** Out of service for that much longer, once this little is left of it. */
const RENEW_TICKS = 50;
/** Its victim is told of the same thing once in this many ticks. */
const NOTICE_TICKS = 900;

function isWithinReach(mg: Game, sub: Unit, building: Unit): boolean {
  return (
    mg.euclideanDistSquared(sub.tile(), building.tile()) <=
    SUB_CLOSE_RANGE * SUB_CLOSE_RANGE
  );
}

/** Whether a submarine of `owner` may close `building`, wherever it is. */
export function mayClose(mg: Game, owner: Player, building: Unit): boolean {
  return (
    building.isActive() &&
    // Put out of service by something else, it is worth holding all the same.
    (!building.isUnderConstruction() || building.isDisabled()) &&
    areFoesAtSea(mg, owner, building.owner())
  );
}

/** The submarines of its owner that hold `building`, or are about to. */
export function besiegersOf(building: Unit, owner: Player): Unit[] {
  return owner
    .units(UnitType.Submarine)
    .filter((s) => s.isActive() && s.siege()?.building === building);
}

/** The building its mission sent `sub` to, or null. */
export function raidOf(mg: Game, sub: Unit): Unit | null {
  const raid = missionOf(sub)?.raids?.find((r) => r.ship === sub.id());
  if (raid === undefined) return null;
  return mg.unit(raid.building) ?? null;
}

/** What `sub` closes from where it is: what it was sent to, or a port. */
function choose(mg: Game, sub: Unit): Unit | null {
  const owner = sub.owner();
  const raid = raidOf(mg, sub);
  if (raid !== null && mayClose(mg, owner, raid)) {
    return isWithinReach(mg, sub, raid) ? raid : null;
  }
  const sea = mg.getWaterComponent(sub.tile());
  if (sea === null) return null;
  const now = sub.siege()?.building;
  let best: Unit | null = null;
  let bestD = Infinity;
  for (const { unit, distSquared } of mg.nearbyUnits(
    sub.tile(),
    SUB_CLOSE_RANGE,
    [UnitType.Port],
    undefined,
    // The one it holds is out of service.
    true,
  )) {
    if (!mayClose(mg, owner, unit)) continue;
    if (!mg.hasWaterComponent(unit.tile(), sea)) continue;
    // What it already holds, rather than one it would have to start on.
    if (unit === now) return unit;
    if (distSquared > bestD || (distSquared === bestD && best !== null)) {
      continue;
    }
    if (besiegersOf(unit, owner).some((s) => s !== sub)) continue;
    best = unit;
    bestD = distSquared;
  }
  return best;
}

/**
 * Every SIEGE_CHECK_TICKS, for a submarine that is not away to mend: closes
 * what it lies off, once it has been there long enough.
 */
export function besiege(mg: Game, sub: Unit, ticks: number): void {
  const building = choose(mg, sub);
  if (building === null) {
    if (sub.siege() !== null) sub.setSiege(null);
    return;
  }
  let siege = sub.siege();
  if (siege?.building !== building) {
    siege = { building, since: ticks };
    sub.setSiege(siege);
  }
  if (ticks - siege.since < SIEGE_TICKS) return;
  const owner = sub.owner();
  const ready = besiegersOf(building, owner).filter(
    (s) => ticks - s.siege()!.since >= SIEGE_TICKS,
  );
  if (ready.length < submarinesNeeded(building.type(), building.level())) {
    return;
  }
  if (building.isDisabled() && building.disabledEnd() - ticks > RENEW_TICKS) {
    return;
  }
  const isNews = building.heldBy() !== owner;
  building.disable(GUN_HOLD_TICKS, owner);
  // As long as it is held, the war goes on.
  mg.wars().hostile(owner, building.owner(), ticks);
  if (isNews) tell(mg, sub, building, ticks);
}

/** Whether what `sub` does to the coast gives it away in this tick. */
export function showsItself(sub: Unit, ticks: number): boolean {
  const siege = sub.siege();
  if (siege === null) return false;
  const ready = ticks - siege.since - SIEGE_TICKS;
  return ready >= 0 && ready % SIEGE_CYCLE_TICKS < SIEGE_SHOWS_TICKS;
}

/** When each pair was last told of a port, and of a gun. Messages only, so not
 *  part of the state. */
const told = new WeakMap<Player, Map<string, number>>();

function tell(mg: Game, sub: Unit, building: Unit, now: number): void {
  const owner = sub.owner();
  const victim = building.owner();
  const last = told.get(owner) ?? new Map<string, number>();
  told.set(owner, last);
  const isPort = building.type() === UnitType.Port;
  const key = `${victim.smallID()}:${isPort}`;
  if (now - (last.get(key) ?? -Infinity) < NOTICE_TICKS) return;
  last.set(key, now);
  if (victim.type() === PlayerType.Human) {
    mg.displayMessage(
      isPort ? "events_display.port_held" : "events_display.gun_held",
      MessageType.NAVAL_INVASION_INBOUND,
      victim.id(),
      undefined,
      { name: owner.displayName() },
      building.id(),
      owner.id(),
      building.tile(),
    );
  }
  if (owner.type() === PlayerType.Human) {
    mg.displayMessage(
      isPort ? "events_display.holds_port" : "events_display.holds_gun",
      MessageType.CAPTURED_ENEMY_UNIT,
      owner.id(),
      undefined,
      { name: victim.displayName() },
      building.id(),
      victim.id(),
      building.tile(),
    );
  }
}
