import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { WorldEventUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { eventCentre } from "@sovnation/engine-lib/game/WorldEvents";
import type { GameView } from "./view";

/** What of mine can be hit away from my land. */
const AFLOAT: readonly UnitType[] = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
  UnitType.TransportShip,
];

/**
 * Whether some of my land lies within `reach` tiles of `tile`. It looks at one
 * tile in `step`: enough to catch any piece of land worth naming.
 */
export function myLandNear(
  game: GameView,
  tile: TileRef,
  reach: number,
  step = Math.max(2, Math.ceil(reach / 8)),
): boolean {
  const me = game.myPlayer();
  if (me === null) return false;
  const mine = me.smallID();
  if (game.ownerID(tile) === mine) return true;
  const cx = game.x(tile);
  const cy = game.y(tile);
  const n = Math.floor(reach / step);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const [dx, dy] = [i * step, j * step];
      if (dx * dx + dy * dy > reach * reach) continue;
      if (!game.isValidCoord(cx + dx, cy + dy)) continue;
      if (game.ownerID(game.ref(cx + dx, cy + dy)) === mine) return true;
    }
  }
  return false;
}

/** Whether a ship of mine is within `reach` tiles of `tile`. */
export function myShipNear(
  game: GameView,
  tile: TileRef,
  reach: number,
): boolean {
  const me = game.myPlayer();
  if (me === null) return false;
  return game
    .nearbyUnits(tile, reach, AFLOAT)
    .some(({ unit }) => unit.owner() === me);
}

/** Whether what happens on `tile`, and `reach` tiles around, happens to me. */
export function touchesMe(
  game: GameView,
  tile: TileRef,
  reach: number,
): boolean {
  return myLandNear(game, tile, reach) || myShipNear(game, tile, reach);
}

/** Tiles round an event of the world that are near enough to matter. */
const MARGIN = 6;

/**
 * Whether a world event reaches my land or my units: everywhere events always
 * do; the others when they cover a tile of mine or a unit of mine, or will as
 * they travel.
 */
export function worldEventTouchesMe(
  game: GameView,
  event: Pick<WorldEventUpdate, "tile" | "radius" | "to" | "startAt" | "endAt">,
): boolean {
  if (event.radius <= 0) return true;
  const me = game.myPlayer();
  if (me === null) return false;
  const r = event.radius + MARGIN;
  const { startAt, endAt, to } = event;
  // A storm that travels: all along its way, a radius at a time.
  const steps =
    to === undefined
      ? 0
      : Math.ceil(Math.sqrt(game.euclideanDistSquared(event.tile, to)) / r);
  const centres = [event.tile];
  for (let i = 1; i <= steps; i++) {
    const at = startAt + ((endAt - startAt) * i) / steps;
    centres.push(eventCentre(game, event, at));
  }
  return centres.some((centre) => {
    const cx = game.x(centre);
    const cy = game.y(centre);
    for (const u of me.units()) {
      const dx = game.x(u.tile()) - cx;
      const dy = game.y(u.tile()) - cy;
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return myLandNear(game, centre, r, 2);
  });
}
