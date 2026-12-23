import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  EmpAim,
  EmpBlock,
  Structures,
  Tick,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  canLaunchEmp,
  EMP_LAUNCHERS,
  EMP_MAX_SHARE,
  EMP_RANGE,
  EMP_RELOAD_TICKS,
  EMP_SHELTER_TICKS,
  empTargetNear,
} from "@sovnation/engine-lib/game/EmpRules";
import { CYBER_TARGETS } from "@sovnation/engine-lib/game/InfluenceRules";
import { STRIKE_SHELTER_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import type { Game, Player, Unit } from "../../game/Game";
import { isSheltered } from "./Strike";

/**
 * SovNation: which building an EMP missile sent at a spot goes for, what
 * launches it, and why none leaves (rules: engine-lib/game/EmpRules.ts).
 */

export interface EmpShot {
  launcher: Unit;
  target: Unit;
}

export interface EmpRefusal {
  target: Unit | null;
  block: EmpBlock;
  /** Tick from which the block is over, 0 when that is not known. */
  until: Tick;
}

/** The shot `attacker` can fire at `tile` now, or why it can't. */
export function planEmpShot(
  mg: Game,
  attacker: Player,
  tile: TileRef,
): EmpShot | EmpRefusal {
  const target = mg.isValidRef(tile)
    ? empTargetNear<Unit>(mg, attacker.smallID(), tile)
    : null;
  if (target === null) return { target, block: "no_target", until: 0 };
  return (
    empBlock(mg, attacker, target) ??
    (isAtLimit(mg, target.owner(), target)
      ? { target, block: "too_many", until: 0 }
      : nearestLauncher(mg, attacker, target))
  );
}

/** What an EMP missile sent at `tile` would do, for the player's screen. */
export function empAim(mg: Game, attacker: Player, tile: TileRef): EmpAim {
  const shot = planEmpShot(mg, attacker, tile);
  const target = shot.target?.tile() ?? null;
  return "launcher" in shot
    ? { target, block: null, until: 0 }
    : { target, block: shot.block, until: shot.until };
}

/** Why a missile of `attacker` would do nothing to `target`, or null. */
export function empBlock(
  mg: Game,
  attacker: Player,
  target: Unit,
): EmpRefusal | null {
  const no = (block: EmpBlock, until: Tick = 0): EmpRefusal => ({
    target,
    block,
    until,
  });
  const victim = target.owner();
  if (!attacker.canAttackPlayer(victim)) {
    if (attacker.isFriendly(victim)) return no("ally");
    const peace = mg.wars().peaceUntil(attacker, victim);
    return peace > 0 ? no("peace", peace) : no("truce");
  }
  const stopped = Math.max(target.conversionEnd(), target.disabledEnd());
  if (target.isUnderConstruction()) {
    return no("off", target.isConverting() ? stopped : 0);
  }
  const shelter = shelteredUntil(mg, target);
  return shelter > mg.ticks() ? no("sheltered", shelter) : null;
}

/** Tick until which `building` is safe from EMP missiles. */
function shelteredUntil(mg: Game, building: Unit): Tick {
  const emp = building.disabledEnd();
  return Math.max(
    emp > 0 ? emp + EMP_SHELTER_TICKS : 0,
    isSheltered(mg, building)
      ? building.conversionEnd() + STRIKE_SHELTER_TICKS
      : 0,
  );
}

/**
 * Whether missiles switched off as many of `victim`'s buildings as may be,
 * counting those one is on its way to: none is ever fired for nothing. What a
 * cyberattack put in the dark is not their doing.
 */
function isAtLimit(mg: Game, victim: Player, target: Unit): boolean {
  const buildings = victim.units(Structures.types);
  const off = new Set<Unit>();
  const dark = mg.influences().find(victim.smallID(), "cyberattack") !== null;
  for (const b of buildings) {
    if (!b.isDisabled()) continue;
    if (!dark || !CYBER_TARGETS.includes(b.type())) off.add(b);
  }
  for (const missile of mg.units(UnitType.EmpMissile)) {
    const aimedAt = missile.targetUnit();
    if (missile.isActive() && aimedAt?.owner() === victim) off.add(aimedAt);
  }
  if (off.has(target)) return false;
  return off.size >= Math.max(1, Math.floor(buildings.length * EMP_MAX_SHARE));
}

/**
 * Buildings of `victim` missiles are on their way to: a volley at one of them
 * counts once, however many it takes to get past what guards it. The volley
 * of `own.by` at `own.at` is left out, unless another country aims there too.
 */
export function empsInFlightAt(
  mg: Game,
  victim: Player,
  own?: { at: Unit; by: Player },
): number {
  const aimedAt = new Set<Unit>();
  let shared = false;
  for (const missile of mg.units(UnitType.EmpMissile)) {
    const target = missile.targetUnit();
    if (!missile.isActive() || target?.owner() !== victim) continue;
    aimedAt.add(target);
    if (target === own?.at && missile.owner() !== own.by) shared = true;
  }
  if (own !== undefined && !shared) aimedAt.delete(own.at);
  return aimedAt.size;
}

/** Tick from which `launcher` can fire: the one place its reload is read. */
export function empReadyAt(mg: Game, launcher: Unit): Tick {
  if (mg.config().cheatApplies("ready", launcher.owner())) return 0;
  return Math.max(0, launcher.empFiredAt() + EMP_RELOAD_TICKS);
}

function nearestLauncher(
  mg: Game,
  attacker: Player,
  target: Unit,
): EmpShot | EmpRefusal {
  const now = mg.ticks();
  const range2 = EMP_RANGE * EMP_RANGE;
  let launcher: Unit | null = null;
  let bestD = Infinity;
  let soonest = Infinity;
  for (const unit of attacker.units(EMP_LAUNCHERS)) {
    const d = mg.euclideanDistSquared(unit.tile(), target.tile());
    if (d > range2 || !canLaunchEmp(unit)) continue;
    const ready = empReadyAt(mg, unit);
    if (ready > now) {
      soonest = Math.min(soonest, ready);
    } else if (
      d < bestD ||
      (d === bestD && launcher !== null && unit.id() < launcher.id())
    ) {
      launcher = unit;
      bestD = d;
    }
  }
  if (launcher !== null) return { launcher, target };
  return soonest < Infinity
    ? { target, block: "reloading", until: soonest }
    : { target, block: "too_far", until: 0 };
}
