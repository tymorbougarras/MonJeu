import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { SUB_CLOSE_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import type { FleetMission } from "../../game/Fleet";
import type { Game, Player, Unit } from "../../game/Game";
import { isFit } from "./Crew";
import { openWaterNear } from "./Waters";

/** How far off its port a submarine lies, short of what it closes it from. */
const STATION_RANGE = SUB_CLOSE_RANGE - 6;

/**
 * SovNation: the submarines of a mission against `foe` each hold one of its
 * ports, the greatest first; those that have none stay with the fleet.
 */
export function sendSubmarines(
  mg: Game,
  mission: FleetMission,
  foe: Player,
  crew: readonly Unit[],
): void {
  const subs = crew
    .filter((s) => s.type() === UnitType.Submarine && isFit(s))
    .sort((a, b) => a.id() - b.id());
  if (subs.length === 0) return;
  const ports = foe
    .units(UnitType.Port)
    .filter((p) => p.isActive())
    .sort((a, b) => b.level() - a.level() || a.id() - b.id());
  const held = new Set<Unit>();
  const idle: Unit[] = [];
  for (const sub of subs) {
    const post = sub.warshipState().patrolTile;
    const port =
      post === undefined || !mission.told.includes(sub.id())
        ? undefined
        : ports.find((p) => !held.has(p) && isOff(mg, p, post));
    if (port === undefined) idle.push(sub);
    else held.add(port);
  }
  for (const sub of idle) {
    const sea = mg.getWaterComponent(sub.tile());
    for (const port of ports) {
      if (held.has(port)) continue;
      const post = openWaterNear(mg, port.tile(), sea, STATION_RANGE);
      if (post === null) continue;
      held.add(port);
      sub.updateWarshipState({ patrolTile: post });
      sub.setTargetTile(undefined);
      if (!mission.told.includes(sub.id())) mission.told.push(sub.id());
      break;
    }
  }
}

function isOff(mg: Game, port: Unit, post: TileRef): boolean {
  return (
    mg.euclideanDistSquared(port.tile(), post) <=
    SUB_CLOSE_RANGE * SUB_CLOSE_RANGE
  );
}
