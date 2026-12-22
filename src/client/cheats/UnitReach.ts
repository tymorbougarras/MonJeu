import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CARRIER_AIR_ZONE,
  SUBMARINE_RELOAD_SECONDS,
} from "@sovnation/engine-lib/game/Balance";
import { coastalBatteryRange } from "@sovnation/engine-lib/game/CoastalBattery";
import {
  BOMBER_RANGE,
  BOMBER_REARM_SECONDS,
  SALVO_RANGE,
} from "@sovnation/engine-lib/game/StrikeRules";
import type { GameView, UnitView } from "../view";

/** Warships fire this far (EngineConfig.warshipTargettingRange). */
const WARSHIP_RANGE = 130;

/** How far a unit of that type and level reaches, in tiles; 0: nowhere. */
export function unitReach(
  game: GameView,
  type: UnitType,
  level: number,
): number {
  switch (type) {
    case UnitType.SAMLauncher:
      return game.config().samRange(level);
    case UnitType.DefensePost:
      return game.config().defensePostRange();
    case UnitType.CoastalBattery:
      return coastalBatteryRange(level);
    case UnitType.Warship:
      return WARSHIP_RANGE;
    case UnitType.AircraftCarrier:
      return CARRIER_AIR_ZONE;
    case UnitType.Submarine:
      return SALVO_RANGE;
    case UnitType.Bomber:
      return BOMBER_RANGE;
    default:
      return 0;
  }
}

/** Seconds before `unit` can fire again: 0 when ready, null if it never does. */
export function reloadSeconds(game: GameView, unit: UnitView): number | null {
  const ticks = reloadTicks(game, unit.type());
  if (ticks === null) return null;
  const queue = unit.missileTimerQueue();
  if (queue.length < unit.level()) return 0;
  const left = Math.min(...queue) + ticks - game.ticks();
  return Math.max(0, Math.ceil(left / 10));
}

function reloadTicks(game: GameView, type: UnitType): number | null {
  switch (type) {
    case UnitType.SAMLauncher:
      return game.config().SAMCooldown();
    case UnitType.MissileSilo:
      return game.config().SiloCooldown();
    case UnitType.Submarine:
      return SUBMARINE_RELOAD_SECONDS * 10;
    case UnitType.Bomber:
      return BOMBER_REARM_SECONDS * 10;
    default:
      return null;
  }
}
