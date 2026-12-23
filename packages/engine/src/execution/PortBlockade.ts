import { MessageType } from "@sovnation/engine-api/game/GameTypes";
import {
  blockader,
  BLOCKADE_RANGE,
  BLOCKADE_SHARE,
  BLOCKADE_TYPES,
} from "@sovnation/engine-lib/game/Blockade";
import { Game, Player, Unit } from "../game/Game";
import { isGrounded } from "../game/influence/Embargo";
import { areFoesAtSea } from "./utils/NavalCombat";

/** A person is told of the same blockade once in this many ticks (90 s). */
const NOTICE_TICKS = 900;

/**
 * Who closes `port` right now, or null: only a country at war with its owner.
 * Its submarines (utils/Siege.ts), or a fleet that holds the sea around it
 * (engine-lib/game/Blockade.ts): one that passes by closes nothing.
 */
export function portBlockader(mg: Game, port: Unit): Player | null {
  const held = port.heldBy();
  if (held !== null) return held;
  const owner = port.owner();
  const ships = mg
    .nearbyUnits(port.tile(), BLOCKADE_RANGE, BLOCKADE_TYPES)
    .map(({ unit }) => unit)
    .filter((ship) => {
      const sea = mg.getWaterComponent(ship.tile());
      return (
        !ship.isUnderConstruction() &&
        // Without fuel it closes nothing: it is on its way home.
        !isGrounded(mg, ship.owner() as Player) &&
        sea !== null &&
        mg.hasWaterComponent(port.tile(), sea)
      );
    })
    .sort((a, b) => a.id() - b.id());
  return blockader(ships, (p) =>
    p === owner || p.isFriendly(owner)
      ? "defender"
      : areFoesAtSea(mg, p, owner)
        ? "hostile"
        : "neutral",
  );
}

/**
 * Whether a trade ship between `from` and `to` stays at the quay because one
 * of them is closed. Whoever closes it takes a share of what it would have
 * earned.
 */
export function heldByBlockade(mg: Game, from: Unit, to: Unit): boolean {
  for (const port of [from, to]) {
    const by = portBlockader(mg, port);
    // Nobody closes a port to their own ships.
    if (by === null || by === from.owner() || by === to.owner()) continue;
    const trip = mg.manhattanDist(from.tile(), to.tile());
    const gold = BigInt(
      Math.floor(Number(mg.config().tradeShipGold(trip, by)) * BLOCKADE_SHARE),
    );
    by.addGold(gold, port.tile());
    by.addPiracyGold(gold);
    // As long as a port is held closed, the war goes on.
    mg.wars().hostile(by, port.owner(), mg.ticks());
    tell(mg, by, port);
    return true;
  }
  return false;
}

/** When each pair was last told. Messages only, so not part of the state. */
const told = new WeakMap<Player, Map<number, number>>();

function tell(mg: Game, by: Player, port: Unit): void {
  const victim = port.owner();
  const last = told.get(by) ?? new Map<number, number>();
  told.set(by, last);
  const now = mg.ticks();
  if (now - (last.get(victim.smallID()) ?? -Infinity) < NOTICE_TICKS) return;
  last.set(victim.smallID(), now);
  mg.displayMessage(
    "events_display.port_blockaded",
    MessageType.NAVAL_INVASION_INBOUND,
    victim.id(),
    undefined,
    { name: by.displayName() },
    port.id(),
    by.id(),
    port.tile(),
  );
  mg.displayMessage(
    "events_display.blockade_holds",
    MessageType.CAPTURED_ENEMY_UNIT,
    by.id(),
    undefined,
    { name: victim.displayName() },
    port.id(),
    victim.id(),
    port.tile(),
  );
}
