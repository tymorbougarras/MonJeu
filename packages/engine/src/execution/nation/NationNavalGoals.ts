import {
  Difficulty,
  Gold,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Game, Player } from "../../game/Game";
import { isGreatPower } from "./GreatPowers";
import type { SavingGoal } from "./NationSavings";
import { incomePerMinute } from "./NationUtils";
import { CARRIER_HUNTERS, threateningCarrier } from "./NationWarshipBehavior";

/** Ships and planes a nation orders one by one, late in the game. */
export type FleetUnit =
  | UnitType.AircraftCarrier
  | UnitType.Submarine
  | UnitType.Bomber;

interface FleetPlan {
  /** Most of each a nation keeps. */
  most: Record<FleetUnit, number>;
  /** Only the great powers and the few biggest nations buy carriers and submarines. */
  biggestOnly: boolean;
  /** Carriers all the nations own between them. */
  worldCarriers: number;
}

export const FLEET_PLANS: Record<Difficulty, FleetPlan> = {
  [Difficulty.Easy]: {
    most: {
      [UnitType.AircraftCarrier]: 1,
      [UnitType.Submarine]: 1,
      [UnitType.Bomber]: 1,
    },
    biggestOnly: true,
    worldCarriers: 3,
  },
  [Difficulty.Medium]: {
    most: {
      [UnitType.AircraftCarrier]: 1,
      [UnitType.Submarine]: 1,
      [UnitType.Bomber]: 2,
    },
    biggestOnly: false,
    worldCarriers: 6,
  },
  [Difficulty.Hard]: {
    most: {
      [UnitType.AircraftCarrier]: 1,
      [UnitType.Submarine]: 2,
      [UnitType.Bomber]: 3,
    },
    biggestOnly: false,
    worldCarriers: 10,
  },
  [Difficulty.Impossible]: {
    most: {
      [UnitType.AircraftCarrier]: 2,
      [UnitType.Submarine]: 3,
      [UnitType.Bomber]: 4,
    },
    biggestOnly: false,
    worldCarriers: 14,
  },
};

/** Odds of each being picked next to the bombs (2, NationSavings). */
const WEIGHTS: Record<FleetUnit, number> = {
  // As likely as the bombs: nothing else crosses an ocean.
  [UnitType.AircraftCarrier]: 2,
  [UnitType.Submarine]: 1.2,
  [UnitType.Bomber]: 1.6,
};

/** It saves up for what this many minutes of income pay for. */
const REACH_MINUTES = 10;
/** It starts to save this long before a unit opens (seconds). */
const LEAD_SECONDS = 180;

export const FLEET_UNITS: readonly FleetUnit[] = [
  UnitType.AircraftCarrier,
  UnitType.Submarine,
  UnitType.Bomber,
];

/**
 * The ships and planes a nation would save up for right now: only those it
 * still wants, has a use for, and could pay for in about ten minutes of
 * income. NationSavings draws one of them, by weight, and sticks to the one it
 * `held` even when a war costs it some of that income.
 */
export function navalGoals(
  game: Game,
  player: Player,
  held: UnitType | null = null,
): SavingGoal[] {
  const goals: SavingGoal[] = [];
  let income: number | null = null;
  for (const type of FLEET_UNITS) {
    if (!wants(game, player, type)) continue;
    const price: Gold = game.unitInfo(type).cost(game, player);
    income ??= incomePerMinute(game, player);
    const effort = Number(price) / Math.max(1, income * REACH_MINUTES);
    if (type !== held && effort > 1) continue;
    // The harder it is to pay for, the more it leans to something cheaper;
    // and one of each before a second, but for the pair that sinks a carrier.
    const others =
      type === UnitType.Submarine && huntsCarrier(game, player)
        ? 0
        : player.unitCount(type);
    const weight = (WEIGHTS[type] * (1.2 - Math.min(1, effort))) / (1 + others);
    goals.push({ type, price, weight });
  }
  return goals;
}

/** Whether `player` has a use for one more `type`, price aside. */
export function wants(game: Game, player: Player, type: FleetUnit): boolean {
  const config = game.config();
  if (config.isUnitDisabled(type)) return false;
  const plan = FLEET_PLANS[config.gameConfig().difficulty];
  if (
    player.unitCount(type) >= plan.most[type] &&
    !(type === UnitType.Submarine && huntsCarrier(game, player))
  ) {
    return false;
  }
  if (
    game.elapsedGameSeconds() + LEAD_SECONDS <
    config.endgameOpensAtSeconds(player, type)
  ) {
    return false;
  }
  if (type === UnitType.Bomber) {
    return (
      player.unitCount(UnitType.Airport) > 0 ||
      player.unitCount(UnitType.AircraftCarrier) > 0
    );
  }
  if (player.unitCount(UnitType.Port) === 0) return false;
  if (
    type === UnitType.AircraftCarrier &&
    game
      .units(UnitType.AircraftCarrier)
      .filter((c) => c.owner().type() === PlayerType.Nation).length >=
      plan.worldCarriers
  ) {
    return false;
  }
  return !plan.biggestOnly || isMajorNation(game, player);
}

/**
 * From Medium up: whether an enemy carrier rules its waters and it lacks the
 * submarines to sink it. One alone never does.
 */
function huntsCarrier(game: Game, player: Player): boolean {
  return (
    game.config().gameConfig().difficulty !== Difficulty.Easy &&
    player.unitCount(UnitType.Submarine) < CARRIER_HUNTERS &&
    threateningCarrier(game, player) !== null
  );
}

/** A great power, or one of the few biggest nations. */
export function isMajorNation(game: Game, player: Player): boolean {
  return isGreatPower(game, player) || isAmongBiggest(game, player);
}

/** How many nations count as the biggest: the great powers may all be gone by then. */
const BIGGEST = 5;

function isAmongBiggest(game: Game, player: Player): boolean {
  let bigger = 0;
  for (const p of game.players()) {
    if (
      p.type() === PlayerType.Nation &&
      p.numTilesOwned() > player.numTilesOwned() &&
      ++bigger >= BIGGEST
    ) {
      return false;
    }
  }
  return true;
}
