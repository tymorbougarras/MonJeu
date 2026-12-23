/**
 * What a building's token counts down or up in the ring round it: its
 * building site, its missiles, an outage, its demolition.
 */

import type { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { Config } from "@sovnation/engine-lib/configuration/Config";
import type { UnitState } from "../../types";
import {
  UT_AIRPORT,
  UT_CITY,
  UT_MISSILE_SILO,
  UT_PORT,
  UT_SAM_LAUNCHER,
} from "../../types";
import { EMP_DARK, EMP_RELIGHT, EMP_SPARK } from "../effects/empTimes";

/** The numbers are structure.frag.glsl's. */
export const enum Ring {
  None = 0,
  Building = 1,
  Outage = 2,
  Reloading = 3,
  Demolition = 4,
  /** Off with all the others of its country: dark, nothing more to say. */
  PowerCut = 5,
  /** A port or an airport nothing may leave: barred. */
  Closed = 6,
  /** The land it stands on is on fire. */
  Burning = 7,
}

/** What a whole country is under, as its tokens tell it; they add up. */
export const enum Under {
  Nothing = 0,
  /** No power anywhere (cyberattack). */
  NoPower = 1,
  /** Its trade is stopped (embargo). */
  Embargo = 2,
  /** Its towns are dark (mobilization). */
  Levy = 4,
}

const NEARLY = 0.999;
const TICKS_A_SECOND = 10;
const SPARK = Math.round(EMP_SPARK * TICKS_A_SECOND);
const FLICKERS_OUT = Math.round(EMP_DARK * TICKS_A_SECOND);
const FLICKERS_BACK = Math.round(EMP_RELIGHT * TICKS_A_SECOND);

/**
 * The kind of ring, plus how much of it is lit (0 to just under 1).
 * `under`: what its whole country is under.
 */
export function ringOf(
  u: UnitState,
  tick: number,
  config: Config,
  under = Under.Nothing,
): number {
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
  if (from !== null && until !== null && isOut(tick, from, until)) {
    if (under === Under.NoPower) return Ring.PowerCut;
    return lit(Ring.Outage, (until - tick) / Math.max(1, until - from));
  }
  if (u.unitType === UT_MISSILE_SILO || u.unitType === UT_SAM_LAUNCHER) {
    const ready = missilesReady(u, tick, config);
    if (ready < 1) return lit(Ring.Reloading, ready);
  }
  const trades = u.unitType === UT_PORT || u.unitType === UT_AIRPORT;
  if (trades && (under & Under.Embargo) !== 0) return Ring.Closed;
  if (u.unitType === UT_CITY && (under & Under.Levy) !== 0) {
    return Ring.PowerCut;
  }
  return Ring.None;
}

/** An outage, or the light that flickers for a moment after it. */
export function hasOutage(u: UnitState, tick: number): boolean {
  return tick < (u.disabledEnd ?? 0) + FLICKERS_BACK;
}

/** The lights of a token flicker as they go out and as they come back. */
function isOut(tick: number, from: number, until: number): boolean {
  if (tick >= until + FLICKERS_BACK || tick < from + SPARK) return false;
  if (tick >= from + FLICKERS_OUT && tick < until) return true;
  return tick % 3 !== 0;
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
