import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type {
  ActiveWorldEvent,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { Game } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";

/** A world event that rages there from now on, for `ticks`. */
export function rageAt(
  game: Game,
  kind: WorldEventKind,
  tile: TileRef,
  radius: number,
  ticks = 600,
): ActiveWorldEvent {
  const now = game.ticks();
  const event: ActiveWorldEvent = {
    id: 900 + kind,
    kind,
    region: 0,
    tile,
    radius,
    warnAt: now - 2,
    startAt: now - 1,
    endAt: now + ticks,
  };
  worldEvents(game).push(event);
  return event;
}
