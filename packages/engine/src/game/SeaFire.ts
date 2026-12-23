import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  isShipInService,
  SEA_FIRE_MAX_SHIPS,
  SEA_FIRE_RANGE,
  seaFirePercent,
  shipWeight,
} from "@sovnation/engine-lib/game/SeaRules";
import { areFoesAtSea } from "../execution/utils/NavalCombat";
import type { Game, Player } from "./Game";

/**
 * SovNation: ships off a coast weigh in the fighting on it. Three within
 * SEA_FIRE_RANGE of a tile make those who hold it worth half as much; as many
 * of the defender's make up for them, and three alone make them worth half as
 * much again (the law of the front, engine-lib's Contact). Only the two countries that fight count, not their
 * allies, and free land and tribes know nothing of it.
 */
export interface SeaFire {
  /** x, y and weight of each ship, one after the other. */
  attacker: readonly number[];
  defender: readonly number[];
}

/** The ships of a player that count, worked out once a tick. */
const fleets = new WeakMap<
  Game,
  { tick: number; of: Map<number, readonly number[]> }
>();
const NO_SHIPS: readonly number[] = [];
const REACH = SEA_FIRE_RANGE * SEA_FIRE_RANGE;

function shipsOf(mg: Game, player: Player): readonly number[] {
  const out: number[] = [];
  for (const type of [UnitType.Warship, UnitType.AircraftCarrier] as const) {
    for (const ship of player.units(type)) {
      if (!isShipInService(ship)) continue;
      out.push(mg.x(ship.tile()), mg.y(ship.tile()), shipWeight(type));
    }
  }
  return out.length === 0 ? NO_SHIPS : out;
}

/** The same, kept for the rest of the tick. */
function shipsThisTick(mg: Game, player: Player): readonly number[] {
  const tick = mg.ticks();
  let known = fleets.get(mg);
  if (known === undefined || known.tick !== tick) {
    known = { tick, of: new Map() };
    fleets.set(mg, known);
  }
  let ships = known.of.get(player.smallID());
  if (ships === undefined) {
    ships = shipsOf(mg, player);
    known.of.set(player.smallID(), ships);
  }
  return ships;
}

/**
 * The ships that weigh in what `attacker` takes from `defender` this tick, or
 * null when none does.
 */
export function seaFire(
  mg: Game,
  attacker: Player,
  defender: Player | null,
  /** Asked from outside a tick: leaves no trace. */
  peek = false,
): SeaFire | null {
  if (
    defender === null ||
    defender.type() === PlayerType.Bot ||
    attacker.type() === PlayerType.Bot
  ) {
    return null;
  }
  const ships = peek ? shipsOf : shipsThisTick;
  const ours = ships(mg, attacker);
  const theirs = ships(mg, defender);
  if (ours.length === 0 && theirs.length === 0) return null;
  if (!areFoesAtSea(mg, attacker, defender)) return null;
  return { attacker: ours, defender: theirs };
}

/** What the ships off that tile make of each who holds it, in percent. */
export function seaFireAt(
  mg: Game,
  { attacker, defender }: SeaFire,
  tile: TileRef,
): number {
  const x = mg.x(tile);
  const y = mg.y(tile);
  return seaFirePercent(near(attacker, x, y), near(defender, x, y));
}

function near(ships: readonly number[], x: number, y: number): number {
  let weight = 0;
  for (let i = 0; i < ships.length; i += 3) {
    const dx = ships[i] - x;
    const dy = ships[i + 1] - y;
    if (dx * dx + dy * dy > REACH) continue;
    weight += ships[i + 2];
    if (weight >= SEA_FIRE_MAX_SHIPS) break;
  }
  return weight;
}
