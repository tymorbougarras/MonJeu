import { Difficulty, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { PlayerLike } from "@sovnation/engine-api/game/ReadViews";

/**
 * SovNation balance: the pacing of a 45 to 60 minute game in three phases
 * (expansion 0–10 min, fronts 10–30 min, endgame from 30 min), where
 * defending is cheaper than attacking. Land pays, in gold and in troops, but
 * less and less per tile, so size helps without deciding the game. OpenFront's numbers were
 * tuned for 15–25 minute games. Every number the balance plan changed from
 * them lives here, so a tuning pass touches one file.
 */

// ---- Troops --------------------------------------------------------------

/**
 * Troop regrowth, all players. OpenFront refills an army from 5% to 90% of
 * its cap in 45–90 s; at 0.6 it takes 1.5–2.5 min, so losing a battle costs.
 * Tuned on 70-minute AI games on the Earth map (12 Dec 2026): 0.4, with the
 * 1.5 defence below, froze the middle game (the leader stuck under 10% of
 * the land from minute 10 to 50).
 */
export const TROOP_REGEN_MULT = 0.6;

/**
 * Farms: regrowth x(1 + MAX * (1 - DECAY^levels)); +15% at level 1 (it was
 * +10%, and nobody bought a farm twice).
 */
export const FARM_MAX_BONUS = 1;
export const FARM_DECAY = 0.85;

/**
 * Troop cap: 2 x (tiles^0.6 x LAND + 50K) + CITY per city level. Until 21 Dec
 * 2026 land counted 1000 and a city 250K: 23 cities held three times what 5%
 * of the world did, so conquering paid less than stacking cities.
 */
export const TROOPS_PER_LAND = 1_500;
export const TROOPS_PER_CITY = 150_000;

/** Seconds between two donations (troops or gold) to the same ally. */
export const DONATE_COOLDOWN_SECONDS = 60;

// ---- Peace ---------------------------------------------------------------

/** How long a peace two countries signed holds; nothing can break it before. */
export const PEACE_TICKS = 4 * 600;
/** How long an offer of peace waits for its answer. */
export const PEACE_OFFER_TICKS = 300;
/** After a no, how long before the same country may be asked again. */
export const PEACE_RETRY_TICKS = 300;

// ---- Soldiers -------------------------------------------------------------
// The law of the front (Contact.ts): at each place the more numerous wins.
// Amounts are engine troops: ten times the figure on screen.

/** Tiles a second between armies of the same order: 2 to 1 takes 6 of them in
 *  10 s. The dial for the pace of the world. */
export const FRONT_SPEED = 1.6;
/** From this many against one, the line moves; below, it holds. */
export const EDGE = 1.25;
/** From this many against one, a front is crushed: the line goes faster with
 *  the square root of the number, up to so many times faster. Without it, a
 *  second click on a weak neighbour would change nothing. */
export const CRUSH_FROM = 4;
export const CRUSH_MOST = 3;
/** Share of those facing them that both sides lose each second. The dial for
 *  the dead. */
export const KILL = 0.025;
/** Nobody loses more than KILL times this many times their own number. */
export const LOSS_CAP = 2;
/** What the inhabitants of a tile are worth to defend it: never empty, never
 *  enough to hide the soldiers put there or taken away. */
export const MILITIA = 5;
/** Soldiers a tile just taken keeps: so many times what the country has on each
 *  of its own, on average, and no more than that many. The land won is held,
 *  and a column wears out as it goes. */
export const GARRISON = 4;
export const GARRISON_MOST = 200;
/** Of those a tile asks for, this share falls taking it: land costs lives,
 *  even where nobody holds it, and an army wears out conquering. */
export const GARRISON_DEAD = 0.5;
/** The same on a tribe's land: nobody comes to take it back. */
export const TRIBE_GARRISON = 1;
export const TRIBE_GARRISON_MOST = 30;
/** The ground never makes a defender worth more than this many. */
export const GROUND_MOST = 3;
/** A defence post: its country's soldiers around count double. */
export const POST_WEIGHT = 2;
/** The front of an attack, in cells, for the size of the country. */
export const FRONT_CELLS_PER_ROOT = 1 / 32;
export const FRONT_CELLS_LEAST = 4;
export const FRONT_CELLS_MOST = 24;
/** Over CRUSH_FROM against one, those too many spill over onto the border
 *  beside: the front widens, up to so many times what the country opens with
 *  a small attack, and so many cells every two seconds. */
export const SPILL_MOST = 4;
export const SPILL_STEP = 6;
/** Tiles a second of any soldier on the way, on a plain: a click's, G's, H's,
 *  the guard's, everybody's. */
export const MARCH_SPEED = 30;
/** The guard helps by itself, slowly: every so many seconds, no more than this
 *  share of its free soldiers sets off. A hand (key G) does far better. */
export const GUARD_SECONDS = 3;
export const GUARD_SHARE = 0.05;
/** A click first takes this share of each place, the nearest first: the
 *  border next to it thins, it isn't left empty. */
export const TAKE_FIRST = 0.8;
/** Columns a country may have on the way to others, or at grips with them. */
export const FRONTS_MOST = 6;
/** Cells from a running front within which a click strengthens it. */
export const JOIN_REACH = 5;
/** Cells within which a column finds the border again once it has moved. */
export const FRONT_REACH = 12;
/** Seconds without a tile nor a newcomer after which an attack stops. */
export const STALL_SECONDS = 15;
/** Once an attack is over, the land it took can still be taken back until so
 *  many seconds go by without a tile of it changing hands. */
export const PUSH_BACK_SECONDS = 20;

/** Ticks a boat waits at most for the soldiers called to its coast: those who
 *  can walk there by then are called, nobody else. */
export const BOAT_WAIT = 150;

/** Over what the land feeds, this share of those too many leaves each tick:
 *  half of them in 3 s. */
export const OVER_CAP_LEAVE = 0.02;

// ---- Combat --------------------------------------------------------------

/**
 * Attacker losses against a player or a nation (not against tribes or free
 * land): defence 1.3x. 1.5 froze the fronts in the same AI games.
 */
export const DEFENDER_ADVANTAGE = 1.3;
/** Fronts against a player or a nation move this many times slower. */
export const FRONT_SLOWDOWN = 1.3;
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
 * A defense post's own multipliers (OpenFront: x5 losses, x3 slower). On top
 * of the 1.3x defence against any attack on a player, these keep a post
 * about as strong as before (x4.5 and x3.25).
 */
export const DEFENSE_POST_LOSS_MULT = 3.5;
export const DEFENSE_POST_SLOW_MULT = 2.5;
/**
 * A great power against another nation: its losses and its time per tile.
 * They hold about 15% of the land at minute 40 on Medium; on Easy they were
 * past 20% with Medium's figures and could win before the finale.
 */
export const POWER_LOSS_MULT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.8,
  [Difficulty.Medium]: 0.55,
  [Difficulty.Hard]: 0.5,
  [Difficulty.Impossible]: 0.5,
};
export const POWER_SLOW_MULT: Record<Difficulty, number> = {
  [Difficulty.Easy]: 0.9,
  [Difficulty.Medium]: 0.72,
  [Difficulty.Hard]: 0.7,
  [Difficulty.Impossible]: 0.7,
};
/** Seconds a traitor's defence stays halved (OpenFront: 30). */
export const TRAITOR_SECONDS = 60;

// ---- Economy -------------------------------------------------------------

/**
 * Gold a country works out per tick: BASE + LAND x tiles^LAND_POWER. Everyone
 * used to earn the base alone whatever its size, so land paid nothing: 1% of
 * the world now brings +60%, 5% +2 times, 25% +6 times the base.
 */
export const WORK_GOLD_BASE = 100;
export const WORK_GOLD_LAND = 0.06;
export const WORK_GOLD_LAND_POWER = 0.7;

/**
 * Share of OpenFront's gold a trade ship or a cargo plane pays (0.4 before,
 * 76 to 90% of a player's gold) and a train.
 */
export const TRADE_GOLD_MULT = 0.16;
export const TRAIN_GOLD_MULT = 0.25;
/** Trade ships at sea in the whole world, at most (there were 1,183). */
export const TRADE_SHIP_CAP = 350;
/**
 * Toll a coastal battery's owner earns when a foreign ship enters its zone
 * (once per passage, whatever the number of batteries covering it). The
 * ship's owner pays nothing: the gold is new. Tymor wants it tiny: about 1%
 * of a trade ship's cargo, like the real Suez toll. In a 111-nation AI game
 * on Terre, Suez and Gibraltar see ~65 ships a minute from minute 15 (13k
 * gold/min at 200), Malacca and the Channel ~15; open sea next to nothing,
 * since automated ships go round when they can.
 */
export const COASTAL_TOLL_GOLD = 200;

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

/**
 * Blast radii (tiles). The A-bomb (12/30 before) opens a hole worth a push:
 * about a tenth of a big country. The H-bomb (80/100) erased 60% of a nation
 * and all of its army in one click: now a third.
 */
export const ATOM_BLAST = { inner: 20, outer: 36 };
export const HYDROGEN_BLAST = { inner: 52, outer: 74 };
/**
 * Levels an A-bomb takes off each building under it. A city raised for twenty
 * minutes went with one bomb at a million: only the H-bomb and the MIRV raze
 * whatever is there.
 */
export const ATOM_LEVELS = 3;
/**
 * Prices (1.5M and 8M before). One launcher stops either: at 6M the H-bomb did
 * no more than four A-bombs. At 4M the nations razed a third more land.
 */
export const ATOM_PRICE = 1_000_000;
export const HYDROGEN_PRICE = 5_000_000;
/** Troops lost per tile of the blast, over the average each tile holds. */
export const ATOM_DEATHS = 3;
export const HYDROGEN_DEATHS = 1.5;

/**
 * A SAM launcher is for ONE place, where a country puts all it has. At a
 * million each, half the countries owned one by minute 40 and hardly any
 * bomb got through: the n-th (0-based, levels count) costs BASE + n x STEP,
 * without a ceiling, and size alone gives the right to a second, then to a
 * third. Never more: the rest of the land takes its chances.
 */
export const SAM_PRICE_BASE = 2_000_000;
export const SAM_PRICE_STEP = 3_000_000;
/** Share of the world's land from which one may have two launchers, three. */
export const SAM_LAND_SHARES: readonly number[] = [0.03, 0.08];

/** How many SAM launchers a country of `tiles` may have, of `world` in all. */
export function samLimit(tiles: number, world: number): number {
  let limit = 1;
  for (const share of SAM_LAND_SHARES) if (tiles >= share * world) limit++;
  return limit;
}

/** Seconds a missile silo needs between two launches per level (OpenFront: 9). */
export const SILO_RELOAD_SECONDS = 30;
/** Seconds a submarine needs between two salvos (its atom bomb took 180). */
export const SUBMARINE_RELOAD_SECONDS = 60;

// ---- Navy and air ----------------------------------------------------------
//
// The carrier rules the sea: it is the only way across an ocean, five
// warships together lose to it, and everybody sees it. Its counters hinder
// it, then close its deck, then sink it, and none does so in a flash:
// - a coastal battery hits it like any ship that hugs the coast, no further;
// - below half its hull it is out of service and sails home for repairs;
// - two submarines, ten warships or another carrier sink it, in
//   CARRIER_SINK_SECONDS at the very least.

/** The n-th carrier (0-based) costs BASE + n x STEP, up to MAX (was 2.5M). */
export const CARRIER_PRICE_BASE = 4_000_000;
export const CARRIER_PRICE_STEP = 2_000_000;
export const CARRIER_PRICE_MAX = 10_000_000;
export const SUBMARINE_PRICE = 3_000_000;
/** The n-th bomber costs BASE + n x STEP, up to MAX. */
export const BOMBER_PRICE_BASE = 1_000_000;
export const BOMBER_PRICE_STEP = 500_000;
export const BOMBER_PRICE_MAX = 3_000_000;
/** A carrier's hull (a warship has 1000). */
export const CARRIER_MAX_HEALTH = 8000;
/** Nothing sinks a whole carrier faster than this. */
export const CARRIER_SINK_SECONDS = 45;
/** Damage a carrier can take at once, before the limit above slows it. */
export const CARRIER_BURST_DAMAGE = 900;
/**
 * Below this share of its hull a carrier is out of service: its air zone
 * closes (no landing under it, no plane caught, no airlift) and it goes home
 * for repairs, until its hull is back to CARRIER_READY_HEALTH.
 */
export const CARRIER_SERVICE_HEALTH = 0.5;
export const CARRIER_READY_HEALTH = 0.9;
/** Fighters a carrier keeps in the air (was 2; airports no longer have any). */
export const CARRIER_FIGHTERS = 5;
/**
 * How far from its carrier a fighter strikes ships and chases planes.
 * Warships fire up to 130 tiles, so a carrier can hit them first.
 */
export const CARRIER_AIR_ZONE = 140;
/** A fighter's bomb on a ship: three sink a warship (two before). */
export const FIGHTER_BOMB_DAMAGE = 340;
/**
 * On a submarine that just fired and shows itself: one alone is driven off,
 * two together get through.
 */
export const FIGHTER_SUBMARINE_DAMAGE = 16;
/** Ticks a fighter needs to rearm after a strike on a ship (3 s). */
export const FIGHTER_REARM_TICKS = 34;
/**
 * Chance, in percent, that a warship's anti-aircraft guns down a fighter
 * diving on it, plus this much per other warship of its side within
 * WARSHIP_AA_SUPPORT_RANGE, up to the max: a tight squadron is the answer
 * to a carrier.
 */
export const WARSHIP_AA_PERCENT = 8;
export const WARSHIP_AA_PER_ESCORT_PERCENT = 8;
export const WARSHIP_AA_MAX_PERCENT = 40;
export const WARSHIP_AA_SUPPORT_RANGE = 15;
/** Own warships this close to a carrier are repaired this much per tick. */
export const CARRIER_REPAIR_RANGE = 30;
export const CARRIER_REPAIR_PER_TICK = 2;
/** Own trade ships this close to a carrier can't be captured. */
export const CARRIER_TRADE_COVER = 80;
/** A carrier repairs this much per tick near one of its ports, 1.5 min to be fit again. */
export const CARRIER_PORT_REPAIR_PER_TICK = 4;
/** Out of service and far from any port, its crew mends it slowly. */
export const CARRIER_SEA_REPAIR_PER_TICK = 1;

/** A submarine's hull (it was 600). */
export const SUBMARINE_MAX_HEALTH = 800;
/**
 * A submarine fires torpedoes at ships within this many tiles: further than
 * a warship's sonar hears it (20 and 30 before, and it never fired at one).
 */
export const TORPEDO_RANGE = 36;
/** On a carrier; on a warship, which sinks at the fourth. */
export const TORPEDO_DAMAGE = 450;
export const TORPEDO_WARSHIP_DAMAGE = 300;
/** Who hears a submarine under water, and how close it must be (tiles). */
export const WARSHIP_SONAR_RANGE = 22;
export const PORT_SONAR_RANGE = 12;
export const AIRPORT_SONAR_RANGE = 15;
/**
 * A warship's shells do this share of their damage (200 to 300) on another
 * warship or a submarine: a duel lasts half a minute instead of ten seconds,
 * so that there is time to help, to break off, or to go home for repairs.
 */
export const DUEL_DAMAGE_PERCENT = 30;
/** Depth charges: on a submarine it hears, a warship does twice that. */
export const DEPTH_CHARGE_FACTOR = 2;
/** Ticks between two torpedoes (6 s). */
export const TORPEDO_RELOAD_TICKS = 60;
/** A torpedo gives the submarine away for this many ticks (3 s). */
export const TORPEDO_REVEAL_TICKS = 30;

/**
 * Cargo planes trade like trade ships (every partner, same gold curve over
 * the straight distance) but are faster, fly over anything and have the sky
 * to themselves, so they pay this share of a ship's gold and leave less
 * often (CARGO_RARITY times longer odds). At 0.8 and as often as ships, one
 * airport earned 4.3M in 20 minutes, 15 times a port; now about 1M.
 */
export const CARGO_GOLD_SHARE = 0.4;
export const CARGO_RARITY = 4;

// ---- Phases --------------------------------------------------------------

/** Seconds no one can attack a player or a nation at the start. */
export const SPAWN_PROTECTION_SECONDS = 90;

/** Minute of play from which a person who takes no land is prey. */
export const PREY_FROM_MINUTE = 10;

/** What waits for the endgame (phase 3). */
export const ENDGAME_UNITS: ReadonlySet<UnitType> = new Set([
  UnitType.MissileSilo,
  UnitType.AtomBomb,
  UnitType.HydrogenBomb,
  UnitType.MIRV,
  UnitType.Submarine,
  UnitType.Airport,
  UnitType.AircraftCarrier,
  UnitType.Bomber,
]);

/** Minute of play the endgame opens for everyone. */
export const ENDGAME_MINUTE = 30;
/** Minute it opens for whoever holds a working uranium mine. */
export const ENDGAME_URANIUM_MINUTE = 20;

/**
 * An aircraft carrier opens after this share of the wait (minute 20): nobody
 * crosses an ocean without one, so a country at the end of the world, like
 * Australia, would soon have nothing left to take until the endgame.
 */
export const CARRIER_WAIT_SHARE = 2 / 3;

/** Whether `player` holds a finished uranium mine that is not converting. */
export function holdsUranium(player: PlayerLike): boolean {
  return player
    .units(UnitType.UraniumMine)
    .some((m) => m.isActive() && !m.isUnderConstruction());
}

/**
 * Seconds of play (spawn phase excluded) from which `player` may build
 * `type`, one of the endgame units: ENDGAME_MINUTE, or
 * ENDGAME_URANIUM_MINUTE with uranium. A carrier opens sooner.
 */
export function endgameOpensAtSeconds(
  player: PlayerLike,
  type: UnitType | null,
  endgameMinute: number = ENDGAME_MINUTE,
  uraniumMinute: number = ENDGAME_URANIUM_MINUTE,
): number {
  const minute = holdsUranium(player)
    ? Math.min(uraniumMinute, endgameMinute)
    : endgameMinute;
  if (type !== UnitType.AircraftCarrier) return minute * 60;
  return Math.min(minute, endgameMinute * CARRIER_WAIT_SHARE) * 60;
}

/** Most transport boats a country has at sea at once. */
export const MAX_BOATS = 3;
/** Boats bound for small islands it may have on top of those (see Islets). */
export const ISLET_BOATS = 5;
/** Most land of a small island, in tiles: Sicily is one, Ireland isn't. */
export const ISLET_TILES = 400;
