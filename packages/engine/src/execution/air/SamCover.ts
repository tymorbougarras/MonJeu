import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Game, Unit } from "../../game/Game";
import { SAMMissileExecution } from "../SAMMissileExecution";
import { isHostile } from "./AirRules";

/** Planes look out for missile launchers every this many ticks. */
const COVER_CHECK_INTERVAL = 3;

/**
 * SovNation: missile launchers also guard their country against planes that
 * come to bomb it or to drop troops on it (not against those that only fly
 * over, or fly home). One missile, one plane; then the launcher reloads as
 * after a bomb: several planes at once get through a single launcher.
 */
export function drawSamFire(mg: Game, plane: Unit): void {
  if (plane.targetedBySAM()) return;
  if ((mg.ticks() + plane.id()) % COVER_CHECK_INTERVAL !== 0) return;
  const goal = plane.targetTile();
  if (goal === undefined) return;
  const aimedAt = mg.owner(goal);
  if (!aimedAt.isPlayer()) return;
  let best: Unit | null = null;
  let bestD = Infinity;
  for (const { unit, distSquared } of mg.nearbyUnits(
    plane.tile(),
    mg.config().maxSamRange(),
    UnitType.SAMLauncher,
  )) {
    const owner = unit.owner();
    if (owner !== aimedAt && !owner.isFriendly(aimedAt)) continue;
    if (!isHostile(owner, plane.owner()) || unit.isInCooldown()) continue;
    const range = mg.config().dynamicSamRange(unit, mg.ticks());
    if (distSquared > range * range) continue;
    if (
      distSquared < bestD ||
      (distSquared === bestD && best !== null && unit.id() < best.id())
    ) {
      best = unit;
      bestD = distSquared;
    }
  }
  if (best === null) return;
  best.launch();
  plane.setTargetedBySAM(true);
  mg.addExecution(
    new SAMMissileExecution(
      best.tile(),
      best.owner(),
      best,
      plane,
      plane.tile(),
    ),
  );
}
