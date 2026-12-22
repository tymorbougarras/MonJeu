import type { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import { maxHealthWithVeterancy } from "@sovnation/engine-lib/game/Veterancy";
import type { UnitState } from "../../types";

/**
 * Share of its health a unit has left (1 = none lost). Each kind of ship has
 * its own hull, and a veteran's is stronger: as UnitImpl.maxHealth().
 */
export function healthLeft(
  unit: Pick<UnitState, "unitType" | "health" | "veterancy">,
  config: Config,
): number {
  const full = maxHealthWithVeterancy(
    config.unitInfo(unit.unitType as UnitType).maxHealth ?? 1,
    unit.veterancy,
    config.warshipVeterancyHealthBonus(),
  );
  return Math.min(1, (unit.health ?? full) / full);
}

/** Under this share of its health a ship smokes; the worse, the more, and
 *  what is on fire. */
export const SMOKES_UNDER = 0.6;

/**
 * How hurt a ship looks, 0 to 3: scorched, holed and smoking, in ruins and
 * burning. Its health bar only shows when one points at it, so each step has
 * to be told from the last one at a glance.
 */
export function wearOf(left: number): number {
  return left >= 0.88 ? 0 : left >= SMOKES_UNDER ? 1 : left >= 0.3 ? 2 : 3;
}
