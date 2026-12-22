import {
  GameUpdateType,
  type WorldEventUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  ActiveWorldEvent,
  type WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { Game } from "./Game";

const store = new WeakMap<Game, ActiveWorldEvent[]>();

/**
 * The world events of a game, announced or raging (see
 * WorldEventsExecution). Executions read it to apply the zone effects that
 * belong to them (armies, ports, planes).
 */
export function worldEvents(mg: Game): ActiveWorldEvent[] {
  let events = store.get(mg);
  if (events === undefined) {
    events = [];
    store.set(mg, events);
  }
  return events;
}

const ruined = new WeakMap<Game, Set<number>>();

/** The farms (unit ids) that lost the harvest they were growing. */
export function ruinedHarvests(mg: Game): Set<number> {
  let farms = ruined.get(mg);
  if (farms === undefined) {
    farms = new Set();
    ruined.set(mg, farms);
  }
  return farms;
}

/** What the screens are told of an event. */
export function worldEventUpdate(
  e: ActiveWorldEvent,
  phase: WorldEventPhase,
): WorldEventUpdate {
  const { id, kind, region, tile, to, radius, startAt, endAt } = e;
  return {
    type: GameUpdateType.WorldEvent,
    id,
    kind,
    region,
    tile,
    ...(to === undefined ? {} : { to }),
    radius,
    phase,
    startAt,
    endAt,
  };
}
