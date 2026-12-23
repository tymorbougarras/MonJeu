import {
  type ActiveWorldEvent,
  ClosedBy,
  inFlood,
  inWorldEvent,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { Game } from "./Game";
import type { Railroad } from "./Railroad";
import { worldEvents } from "./WorldEventState";

/**
 * SovNation: the railroads that a flood or a fire cuts, from the moment it is
 * announced, as soldiers and people leave (ArmyPerils), until it is over. No
 * train is sent over them, and one that is under way waits in the station
 * before. Those already on them have the time to run out.
 *
 * A monsoon, which lasts for months, cuts none: trains wade, as people do.
 */

/** Whether each event lies across the railroads that were asked about. */
const known = new WeakMap<ActiveWorldEvent, WeakMap<Railroad, boolean>>();

const cutsRails = ({ kind }: ActiveWorldEvent) => {
  const { closes } = WORLD_EVENTS[kind];
  return closes === ClosedBy.Flood || closes === ClosedBy.Fire;
};

/** Whether any railroad may be shut now. */
export function anyRailShut(mg: Game): boolean {
  const tick = mg.ticks();
  return worldEvents(mg).some((e) => tick < e.endAt && cutsRails(e));
}

/** The tick from which trains go over it again, 0 when they do now. */
export function railShutUntil(mg: Game, rail: Railroad): number {
  const tick = mg.ticks();
  let until = 0;
  for (const e of worldEvents(mg)) {
    if (tick >= e.endAt || e.endAt <= until || !cutsRails(e)) continue;
    let rails = known.get(e);
    if (rails === undefined) known.set(e, (rails = new WeakMap()));
    let cut = rails.get(rail);
    if (cut === undefined) rails.set(rail, (cut = liesAcross(mg, e, rail)));
    if (cut) until = e.endAt;
  }
  return until;
}

function liesAcross(mg: Game, e: ActiveWorldEvent, rail: Railroad): boolean {
  const map = mg.map();
  const { tiles } = rail;
  if (tiles.length === 0) return false;
  // Too far away for any of it.
  const far = e.radius + tiles.length * 2;
  if (map.euclideanDistSquared(e.tile, tiles[0]) > far * far) return false;
  // What a military bridge keeps dry is for soldiers: the same on every
  // screen, whenever it is asked.
  return tiles.some(
    (t) =>
      map.isLand(t) &&
      (WORLD_EVENTS[e.kind].closes === ClosedBy.Flood
        ? inFlood(map, e, t, e.startAt)
        : inWorldEvent(map, e, t, e.startAt)),
  );
}
