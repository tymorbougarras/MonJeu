import {
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { Game, Player, Unit } from "../game/Game";

/**
 * SovNation: a country invaded down to its last port has nowhere to bring its
 * ships home. Nothing ever ended them: the carrier of a country with neither
 * town nor port left sailed on for the rest of the game. They now have a
 * while to find a new port, then their crews scuttle them.
 */

/** How long a fleet lasts without a port. */
export const PORTLESS_FLEET_TICKS = 900;

/** Its owner is told once more when this is left (also after a save). */
const LAST_CALL_TICKS = 300;

const FLEET = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;

function warn(game: Game, player: Player, left: number, ship: Unit) {
  if (player.type() !== PlayerType.Human) return;
  game.displayMessage(
    "events_display.fleet_without_port",
    MessageType.UNIT_DESTROYED,
    player.id(),
    undefined,
    { seconds: left / 10 },
    ship.id(),
  );
}

/**
 * One look at `player`'s fleet, `since` being the tick it was found without a
 * port, or null. Returns the same for the next look.
 */
export function checkLostFleet(
  game: Game,
  player: Player,
  since: number | null,
): number | null {
  if (player.units(UnitType.Port).length > 0) return null;
  const ships = player.units(...FLEET);
  if (ships.length === 0) return null;
  const tick = game.ticks();
  const invader = game.conquests().invaderOf(player.smallID(), tick);
  if (since === null) {
    // Ports go down in peacetime too: only an invasion dooms a fleet.
    if (invader === null) return null;
    warn(game, player, PORTLESS_FLEET_TICKS, ships[0]);
    return tick;
  }
  const left = since + PORTLESS_FLEET_TICKS - tick;
  if (left === LAST_CALL_TICKS) warn(game, player, left, ships[0]);
  if (left > 0) return since;

  const flagship = ships[0].tile();
  for (const ship of ships) ship.delete(false);
  if (player.type() === PlayerType.Human) {
    game.displayMessage(
      "events_display.fleet_scuttled",
      MessageType.UNIT_DESTROYED,
      player.id(),
      undefined,
      { count: ships.length },
    );
  }
  const victor = invader === null ? null : game.playerBySmallID(invader);
  if (victor?.isPlayer() && victor.type() === PlayerType.Human) {
    game.displayMessage(
      "events_display.enemy_fleet_scuttled",
      MessageType.CAPTURED_ENEMY_UNIT,
      victor.id(),
      undefined,
      { count: ships.length, name: player.displayName() },
      undefined,
      player.id(),
      flagship,
    );
  }
  return null;
}
