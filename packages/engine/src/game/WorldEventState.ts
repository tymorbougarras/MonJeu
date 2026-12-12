import { ActiveWorldEvent } from "@sovnation/engine-lib/game/WorldEvents";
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
