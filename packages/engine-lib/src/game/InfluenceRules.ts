import {
  Structures,
  Tick,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type {
  InfluenceKind,
  InfluenceTick,
} from "@sovnation/engine-api/game/Influences";
import type {
  PlayerLike,
  UnitLike,
} from "@sovnation/engine-api/game/ReadViews";

// SovNation "Influence": every number of the six (what each one is, and why
// nobody knows who pays, is in engine-api/game/Influences.ts). The client
// shows prices and reasons from here, the engine takes the gold from here.
//
// A price follows what is done, not who does it: the bigger the country, the
// more it costs to shut it down. Ordering the same thing again and again
// costs more each time, and so does anything done to a country that has just
// been through something, whoever did it. And no country is under more than
// two at once: one after another, they used to wipe it off the map.

/** How long each one lasts at most (ticks). */
export const INFLUENCE_TICKS: Readonly<Record<InfluenceKind, Tick>> = {
  mercenaries: 1200,
  embargo: 900,
  guerrilla: 600,
  mobilization: 600,
  bounty: 3000,
  cyberattack: 300,
};

/**
 * Once it is over, how long the same country is left alone by the same
 * thing, or can't do it to itself again (ticks). Whoever fires last wins
 * nothing: nobody can be held in the dark for good.
 */
export const INFLUENCE_SAFE_TICKS: Readonly<Record<InfluenceKind, Tick>> = {
  mercenaries: 0,
  embargo: 1800,
  guerrilla: 600,
  mobilization: 2400,
  bounty: 0,
  cyberattack: 1800,
};

/** An order this recent (ticks, 5 min) raises the price of the next one... */
export const INFLUENCE_REPEAT_TICKS = 3000;
/** ...by this share, each. */
export const INFLUENCE_REPEAT_RAISE = 0.5;

/**
 * How many one country is under at once, whoever ordered them. What it does
 * to itself doesn't count, nor a guerrilla (a defence), nor a bounty: a small
 * sum put on a friend's head would keep everything else away from them.
 */
export const INFLUENCE_AT_ONCE = 2;
/**
 * Its place stays taken this long after the moment it is due to end, even if
 * it ended before: a company of mercenaries that was beaten isn't replaced
 * the minute after.
 */
export const INFLUENCE_REST_TICKS = 600;

/** Whether `kind` takes one of the two places. */
export function takesAPlace(kind: InfluenceKind): boolean {
  return kind === "mercenaries" || kind === "embargo" || kind === "cyberattack";
}

/** What the next order of `kind` costs more than the first one (1: as much). */
export function repeatFactor(
  uses: readonly InfluenceTick[],
  kind: InfluenceKind,
  now: Tick,
): number {
  let recent = 0;
  for (const use of uses) {
    if (use.kind === kind && now - use.tick < INFLUENCE_REPEAT_TICKS) recent++;
  }
  return raiseAfter(recent);
}

/** What an order costs more after `recent` others that raise it. */
export function raiseAfter(recent: number): number {
  return 1 + recent * INFLUENCE_REPEAT_RAISE;
}

/** Prices are round: to the nearest 5,000. */
function round(gold: number): number {
  return Math.max(1, Math.round(gold / 5_000)) * 5_000;
}

// ---------------------------------------------------------------- bounty

/** The least one can put on a head. */
export const BOUNTY_MIN = 100_000;
/** What the go-betweens keep: the rest is the bounty everybody sees. */
export const BOUNTY_FEE_SHARE = 0.1;
/** The whole sum is paid once this share of its land was taken... */
export const BOUNTY_CLAIM_SHARE = 0.2;
/** ...or this many tiles, for a giant, and never fewer than this. */
export const BOUNTY_CLAIM_MAX = 10_000;
export const BOUNTY_CLAIM_MIN = 60;
/** It is posted 3 to 7 seconds after it was paid for: nobody can match them. */
export const BOUNTY_DELAY_TICKS = 30;
export const BOUNTY_DELAY_SPREAD = 40;

/** Tiles to take from a country of `tiles` to empty a bounty on it. */
export function bountyClaimTiles(tiles: number): number {
  const share = Math.floor(tiles * BOUNTY_CLAIM_SHARE);
  return Math.max(BOUNTY_CLAIM_MIN, Math.min(BOUNTY_CLAIM_MAX, share));
}

/** What is left of `gold` once the go-betweens took theirs. */
export function bountyPot(gold: number): number {
  return gold - Math.floor(gold * BOUNTY_FEE_SHARE);
}

// --------------------------------------------------------------- embargo

const EMBARGO_PRICE = 150_000;
const EMBARGO_PRICE_PER_TILE = 2;

/**
 * Whether oil keeps its warships and planes going through an embargo: one
 * well in service is enough.
 */
export function hasWorkingOilWell(player: PlayerLike): boolean {
  return player
    .units(UnitType.OilWell)
    .some((well) => well.isActive() && !well.isUnderConstruction());
}

// ----------------------------------------------------------- cyberattack

const CYBER_PRICE = 200_000;
const CYBER_PRICE_PER_BUILDING = 10_000;
/** The dark goes from the capital to the farthest building in this long. */
export const CYBER_WAVE_TICKS = 20;

/** What a cyberattack switches off: soldiers and bridges need no power. */
export const CYBER_TARGETS: readonly UnitType[] = Structures.types.filter(
  (type) => type !== UnitType.DefensePost && type !== UnitType.MilitaryBridge,
);

/** How many of its buildings a cyberattack has to bring down. */
export function poweredBuildings(player: PlayerLike): number {
  let count = 0;
  for (const type of CYBER_TARGETS) count += player.units(type).length;
  return count;
}

// ---------------------------------------------------------- mobilization

const LEVY_PRICE = 50_000;
const LEVY_PRICE_PER_LEVEL = 15_000;
/** Soldiers its towns send, as a share of those they already feed. */
export const LEVY_SHARE = 0.3;
/** They leave the towns over this long... */
export const LEVY_POUR_TICKS = 150;
/** ...and go home over the last moments. */
export const LEVY_HOME_TICKS = 50;

/**
 * Whether people live in `city`: without power it still does, unlike one being
 * built or just captured.
 */
export function isPeopled(city: UnitLike): boolean {
  return !city.isUnderConstruction() || city.isDisabled();
}

/** Levels of its peopled towns: what its levy and its price follow. */
export function townLevels(player: PlayerLike): number {
  let levels = 0;
  for (const city of player.units(UnitType.City)) {
    if (isPeopled(city)) levels += city.level();
  }
  return levels;
}

// ------------------------------------------------------------- guerrilla

const GUERRILLA_PRICE = 50_000;
const GUERRILLA_PRICE_PER_TILE = 75;
/** Land is worth rising for this long after it was lost (ticks, 3 min). */
export const LOST_LAND_TICKS = 1800;
/** A click this close (tiles) to lost land is about it. */
export const GUERRILLA_AIM_RADIUS = 20;
/** They rise this far around it, on this much land at most. */
export const GUERRILLA_RADIUS = 45;
export const GUERRILLA_MAX_TILES = 3_000;
export const GUERRILLA_MIN_TILES = 30;

// ----------------------------------------------------------- mercenaries

/** How many are sent, as a share of the soldiers they are sent against. */
export const MERCENARY_SHARE = 0.35;
export const MERCENARY_MIN = 60_000;
export const MERCENARY_MAX = 2_000_000;
/**
 * Gold to hire a thousand, then what they take each second they fight: both
 * are dearer when the price is raised.
 */
export const MERCENARY_HIRE_PER_1000 = 900;
export const MERCENARY_PAY_PER_1000 = 12;
/** War is their trade: what a tile costs them, in men and in time. */
export const MERCENARY_LOSS_MULT = 0.6;
export const MERCENARY_SLOW_MULT = 0.4;
/** They are seen coming this long before they land (ticks). */
export const MERCENARY_NOTICE_TICKS = 100;
/** A click this close (tiles) to a border or a coast sends them there. */
export const MERCENARY_AIM_RADIUS = 12;
/** Companies hired against the same country at once. */
export const MERCENARY_MAX_COMPANIES = 2;

/** Soldiers of a company hired against `target`. */
export function mercenariesAgainst(target: PlayerLike): number {
  const share = Math.floor(target.troops() * MERCENARY_SHARE);
  return Math.max(MERCENARY_MIN, Math.min(MERCENARY_MAX, share));
}

/** Gold such a company takes each second it fights. */
export function mercenaryPay(target: PlayerLike, factor: number): number {
  const thousands = mercenariesAgainst(target) / 1000;
  return Math.floor(thousands * MERCENARY_PAY_PER_1000 * factor);
}

// ---------------------------------------------------------------- prices

/**
 * Gold `kind` costs to order on `target` (oneself, for what one does to
 * oneself). `tiles`: the land a guerrilla would take back.
 */
export function influencePrice(
  kind: InfluenceKind,
  target: PlayerLike,
  factor: number,
  tiles = 0,
): number {
  switch (kind) {
    case "mercenaries":
      return round(
        (mercenariesAgainst(target) / 1000) * MERCENARY_HIRE_PER_1000 * factor,
      );
    case "embargo":
      return round(
        (EMBARGO_PRICE + EMBARGO_PRICE_PER_TILE * target.numTilesOwned()) *
          factor,
      );
    case "guerrilla":
      return round(
        (GUERRILLA_PRICE + GUERRILLA_PRICE_PER_TILE * tiles) * factor,
      );
    case "mobilization":
      return round(
        (LEVY_PRICE + LEVY_PRICE_PER_LEVEL * townLevels(target)) * factor,
      );
    case "cyberattack":
      return round(
        (CYBER_PRICE + CYBER_PRICE_PER_BUILDING * poweredBuildings(target)) *
          factor,
      );
    case "bounty":
      // Whatever one puts on it: nothing repeats, nothing is raised.
      return BOUNTY_MIN;
  }
}

/** The least `kind` can cost, whoever it is on: what the menus announce. */
export function influenceFloor(kind: InfluenceKind, factor: number): number {
  switch (kind) {
    case "mercenaries":
      return round((MERCENARY_MIN / 1000) * MERCENARY_HIRE_PER_1000 * factor);
    case "embargo":
      return round(EMBARGO_PRICE * factor);
    case "guerrilla":
      return round(GUERRILLA_PRICE * factor);
    case "mobilization":
      return round(LEVY_PRICE * factor);
    case "cyberattack":
      return round(CYBER_PRICE * factor);
    case "bounty":
      return BOUNTY_MIN;
  }
}
