import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PlayerLike } from "@sovnation/engine-api/game/ReadViews";

/**
 * SovNation balance: the pacing of a 45 to 60 minute game in three phases
 * (expansion 0–10 min, fronts 10–30 min, endgame from 30 min), where
 * defending is cheaper than attacking and income does not snowball with
 * size, so a good strategy can turn a game around. OpenFront's numbers were
 * tuned for 15–25 minute games. Every number the balance plan changed from
 * them lives here, so a tuning pass touches one file.
 */

// ---- Troops --------------------------------------------------------------

/**
 * Troop regrowth, all players. OpenFront refills an army from 5% to 90% of
 * its cap in 45–90 s; at 0.4 it takes 2–4 min, so losing a battle costs.
 */
export const TROOP_REGEN_MULT = 0.4;

/** Farms: regrowth x(1 + MAX * (1 - DECAY^levels)); +10% at level 1. */
export const FARM_MAX_BONUS = 0.8;
export const FARM_DECAY = 0.88;

/** Seconds between two donations (troops or gold) to the same ally. */
export const DONATE_COOLDOWN_SECONDS = 60;

// ---- Combat --------------------------------------------------------------

/** Attacker losses against a player (not against free land): defence 1.5x. */
export const DEFENDER_ADVANTAGE = 1.5;
/** Fronts against a player move this many times slower. */
export const FRONT_SLOWDOWN = 1.5;
/** Most a huge attacker saves on losses / on time (OpenFront: 0.7 / 0.73). */
export const LARGE_ATTACKER_LOSS_DEPTH = 0.35;
export const LARGE_ATTACKER_SPEED_DEPTH = 0.35;
/** Most a huge defender's spread-out land is softened (OpenFront: 0.3). */
export const LARGE_DEFENDER_DEPTH = 0.4;
/**
 * Defender troops per attacking troop at or below which a bigger stack stops
 * paying less (OpenFront: 0.6, so up to -40%; here at most -20%).
 */
export const CHEAPEST_TROOP_RATIO = 0.8;
/**
 * A defense post's own multipliers (OpenFront: x5 losses, x3 slower). With
 * the 1.5x defence everywhere, x3.5 keeps a post as strong as before.
 */
export const DEFENSE_POST_LOSS_MULT = 3.5;
export const DEFENSE_POST_SLOW_MULT = 2.5;
/** Seconds a traitor's defence stays halved (OpenFront: 30). */
export const TRAITOR_SECONDS = 60;

// ---- Economy -------------------------------------------------------------

/** Trade ships, cargo planes and trains pay this share of OpenFront's gold. */
export const TRADE_GOLD_MULT = 0.25;
/** A resource site's price, per gold/tick it pays: pays back in 4 min. */
export const RESOURCE_COST_PER_GOLD_TICK = 2_400;
/** Share of an eliminated country's gold the conqueror takes. */
export const CONQUEST_GOLD_SHARE_PERMILLE = 300n;

/**
 * Price of the n-th unit (0-based, levels count) when it doubles from
 * `base` up to `cap`, then rises by `step` each time, without a ceiling:
 * the rich can no longer buy them in bulk at a flat price.
 */
export function doublingThenSteps(
  n: number,
  base: number,
  cap: number,
  step: number,
): number {
  let price = base;
  let doubled = 0;
  while (doubled < n && price < cap) {
    price *= 2;
    doubled++;
  }
  return Math.min(price, cap) + step * (n - doubled);
}

/** Seconds a missile silo needs between two launches per level (OpenFront: 9). */
export const SILO_RELOAD_SECONDS = 30;
/** Seconds a nuclear submarine needs to reload its bomb (was 120). */
export const SUBMARINE_RELOAD_SECONDS = 180;

// ---- Phases --------------------------------------------------------------

/** Seconds no one can attack a player or a nation at the start. */
export const SPAWN_PROTECTION_SECONDS = 180;

/** What waits for the endgame (phase 3). */
export const ENDGAME_UNITS: ReadonlySet<UnitType> = new Set([
  UnitType.MissileSilo,
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.Submarine,
  UnitType.Airport,
  UnitType.AircraftCarrier,
]);

/** Minute of play the endgame opens for everyone. */
export const ENDGAME_MINUTE = 30;
/** Minute it opens for whoever holds a working uranium mine. */
export const ENDGAME_URANIUM_MINUTE = 20;

/** Whether `player` holds a finished uranium mine that is not converting. */
export function holdsUranium(player: PlayerLike): boolean {
  return player
    .units(UnitType.UraniumMine)
    .some((m) => m.isActive() && !m.isUnderConstruction());
}

/**
 * Seconds of play (spawn phase excluded) from which `player` may build the
 * endgame units: ENDGAME_MINUTE, or ENDGAME_URANIUM_MINUTE with uranium.
 */
export function endgameOpensAtSeconds(
  player: PlayerLike,
  endgameMinute: number = ENDGAME_MINUTE,
  uraniumMinute: number = ENDGAME_URANIUM_MINUTE,
): number {
  const minute = holdsUranium(player)
    ? Math.min(uraniumMinute, endgameMinute)
    : endgameMinute;
  return minute * 60;
}
