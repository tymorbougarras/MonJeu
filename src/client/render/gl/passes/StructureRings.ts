/**
 * What a building's token counts down or up in the ring round it: its
 * building site, its missiles, an outage, its demolition.
 */

import type { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import type { UnitState } from "../../types";
import { UT_MISSILE_SILO, UT_SAM_LAUNCHER } from "../../types";

/** The numbers are structure.frag.glsl's. */
export const enum Ring {
  None = 0,
  Building = 1,
  Outage = 2,
  Reloading = 3,
  Demolition = 4,
}

const NEARLY = 0.999;

/** The kind of ring, plus how much of it is lit (0 to just under 1). */
export function ringOf(u: UnitState, tick: number, config: Config): number {
  const lit = (kind: Ring, share: number) =>
    kind + Math.max(0, Math.min(NEARLY, share));
  if (u.markedForDeletion !== false) {
    const left = u.markedForDeletion - tick;
    return lit(Ring.Demolition, left / config.deletionMarkDuration());
  }
  if (u.underConstruction) {
    const takes =
      config.unitInfo(u.unitType as UnitType).constructionDuration ?? 50;
    const since = u.constructionStartTick ?? tick;
    return lit(Ring.Building, (tick - since) / takes);
  }
  const from = u.disabledStart ?? null;
  const until = u.disabledEnd ?? null;
  if (from !== null && until !== null && until > tick) {
    return lit(Ring.Outage, (until - tick) / Math.max(1, until - from));
  }
  if (u.unitType === UT_MISSILE_SILO || u.unitType === UT_SAM_LAUNCHER) {
    const ready = missilesReady(u, tick, config);
    if (ready < 1) return lit(Ring.Reloading, ready);
  }
  return Ring.None;
}

/** Share of its missiles a launcher has ready, the one being loaded included. */
function missilesReady(u: UnitState, tick: number, config: Config): number {
  const loading = u.missileTimerQueue;
  if (loading.length === 0) return 1;
  const takes =
    u.unitType === UT_SAM_LAUNCHER
      ? config.SAMCooldown()
      : config.SiloCooldown();
  let ready = u.level - loading.length;
  for (const since of loading) ready += (tick - since) / takes;
  return ready / u.level;
}
