import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { isFlooded, type Season } from "./Seasons";
import {
  type ActiveWorldEvent,
  ClosedBy,
  closingEventAt,
  WORLD_EVENTS,
} from "./WorldEvents";

/**
 * SovNation: what keeps every attack on foot off the land at `tile`, or null.
 * Banks under water, land in a sandstorm or on fire: nobody takes them, nor
 * goes through, until it is over. Troops that land from the sea do (they come
 * by boat), and so do those that parachutes drop.
 *
 * @param season - null in a game without seasons.
 */
export function closedGroundAt(
  map: GameMap,
  tile: TileRef,
  season: Season | null,
  events: readonly ActiveWorldEvent[],
  tick: number,
): ClosedBy | null {
  if (season !== null && isFlooded(map, tile, season)) return ClosedBy.Flood;
  if (events.length === 0) return null;
  const event = closingEventAt(map, events, tile, tick);
  return event === null ? null : WORLD_EVENTS[event.kind].closes!;
}
