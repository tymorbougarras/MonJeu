import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { UnitLike } from "@sovnation/engine-api/game/ReadViews";
import { AIRLIFT_RANGE, isAirBase } from "./Airlift";

// SovNation: missiles from submarines, bombs from planes, and the landing
// they open the way for. The engine applies these rules and the client
// explains them (what can fire, why nothing does, how long to wait).
//
// Neither takes land or leaves fallout. What they hit stops working for a
// while; only what is hit again meanwhile loses a level. A building back in
// service is then left alone for a while (STRIKE_SHELTER_TICKS), and one
// strike never reaches more than a quarter of a country's buildings nor its
// last city, so a country that is all coast stays playable.

/** A submarine reaches coasts this far from it (tiles). */
export const SALVO_RANGE = 120;
/** Cruise missiles one submarine fires at once. */
export const SALVO_MISSILES = 4;
/** Gold each submarine's salvo costs. */
export const SALVO_PRICE = 200_000;
/** Submarines surface this long before they fire (ticks, 8 s). */
export const SALVO_NOTICE_TICKS = 80;
/** Missiles reach this far inland from the sea (tiles). */
export const COAST_DEPTH = 20;
/** Buildings this close to the spot clicked are hit first (tiles). */
export const SALVO_SPREAD = 35;
export const CRUISE_MISSILE_SPEED = 5;

/** Farthest a bomber flies from its base (tiles), like an airlift. */
export const BOMBER_RANGE = AIRLIFT_RANGE;
export const BOMBER_SPEED = 2;
/** Seconds a bomber stays on the ground between two flights. */
export const BOMBER_REARM_SECONDS = 45;
/** Places for bombers: per airport level, and on a carrier. */
export const BOMBERS_PER_AIRPORT_LEVEL = 2;
export const BOMBERS_PER_CARRIER = 3;
/** Buildings this close to the spot clicked are bombed first (tiles). */
export const BOMB_SPREAD = 25;
/** A bomb also stops the buildings this close to where it falls (tiles). */
export const BOMB_RADIUS = 6;

/** How long what is hit stays out of service (ticks, 45 s). */
export const STRIKE_KNOCKOUT_TICKS = 450;
/** Back in service, a building is safe from missiles and bombs (2 min). */
export const STRIKE_SHELTER_TICKS = 1200;
/** Ticks a captured structure takes to serve its new owner (30 s + 10 s
 * per level, at most 2.5 min). */
export const CAPTURE_CONVERSION_BASE_TICKS = 300;
export const CAPTURE_CONVERSION_TICKS_PER_LEVEL = 100;
export const CAPTURE_CONVERSION_MAX_TICKS = 1500;

export function captureConversionTicks(level: number): number {
  return Math.min(
    CAPTURE_CONVERSION_MAX_TICKS,
    CAPTURE_CONVERSION_BASE_TICKS + CAPTURE_CONVERSION_TICKS_PER_LEVEL * level,
  );
}

/**
 * When the last stop of a building that a strike caused ends or ended; 0 when
 * it only changed hands, which shelters it from nothing. A hit forgets whose
 * it was, or lasts longer than the capture it falls in.
 */
export function struckEnd(stop: {
  captured: boolean;
  start: number;
  end: number;
  level: number;
}): number {
  const { captured, start, end, level } = stop;
  return captured && end - start <= captureConversionTicks(level) ? 0 : end;
}

/** Ticks a building is still safe, `end` being when its last stop by a strike
 *  ended (struckEnd). */
export function shelterLeft(end: number, now: number): number {
  if (end <= 0 || end > now) return 0;
  return Math.max(0, end + STRIKE_SHELTER_TICKS - now);
}
/** Most of a country's buildings one strike reaches. */
export const STRIKE_MAX_SHARE = 0.25;
/** An enemy coastal battery this close keeps buildings from losing a level. */
export const BATTERY_SHIELD_RANGE = 25;

/** Share of the soldiers around the impact it kills, and most of the army. */
export const MISSILE_TROOP_SHARE = 0.2;
export const MISSILE_TROOP_CAP = 0.005;
export const BOMB_TROOP_SHARE = 0.4;
export const BOMB_TROOP_CAP = 0.025;

/** Most transport planes of an airborne assault, one per air base. */
export const ASSAULT_PLANES = 4;
/** Tiles between two of its drop points. */
export const ASSAULT_SPACING = 9;
/** The enemy knows of it at least this long before the first drop (10 s). */
export const ASSAULT_NOTICE_TICKS = 100;

/** Boats a landing sends side by side. */
export const LANDING_BOATS = 3;
/** Tiles of coast between two of its boats. */
export const LANDING_SPACING = 14;
/** The enemy knows of it at least this long before the boats land (20 s). */
export const LANDING_NOTICE_TICKS = 200;
/** The carrier comes this close to the coast it attacks (tiles). */
export const LANDING_CARRIER_DISTANCE = 70;
/** Its planes silence batteries and posts this close to the beach... */
export const LANDING_SILENCE_RADIUS = 45;
/** ...for this long (ticks, 30 s). */
export const LANDING_SILENCE_TICKS = 300;
/** The boats seize the land this close (tiles) to where they land. */
export const LANDING_RADIUS = 6;
/** Then planes bring fresh troops this often (ticks, 1 min)... */
export const LANDING_REINFORCE_TICKS = 600;
/** ...this many times... */
export const LANDING_REINFORCEMENTS = 4;
/** ...each time this share of the army at home. */
export const LANDING_REINFORCE_SHARE = 0.06;

/** Whether `tile` is land that a submarine's missiles can reach. */
export function isCoastal(
  map: Pick<
    GameMap,
    "x" | "y" | "ref" | "isValidCoord" | "isLand" | "isOceanShore"
  >,
  tile: TileRef,
): boolean {
  if (!map.isLand(tile)) return false;
  const x0 = map.x(tile);
  const y0 = map.y(tile);
  const r2 = COAST_DEPTH * COAST_DEPTH;
  for (let r = 0; r <= COAST_DEPTH; r++) {
    // Square rings outward: on a coast the first ones already answer.
    for (let dy = -r; dy <= r; dy++) {
      const edge = dy === -r || dy === r;
      for (let dx = -r; dx <= r; dx += edge || r === 0 ? 1 : 2 * r) {
        if (dx * dx + dy * dy > r2) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (map.isValidCoord(x, y) && map.isOceanShore(map.ref(x, y))) {
          return true;
        }
      }
    }
  }
  return false;
}

/** How many bombers `base` holds. */
export function hangarSize(base: UnitLike): number {
  return base.type() === UnitType.AircraftCarrier
    ? BOMBERS_PER_CARRIER
    : BOMBERS_PER_AIRPORT_LEVEL * base.level();
}

/** Bombers that can take off for `tile` now, nearest base first. */
export function readyBombers<U extends BomberLike>(
  map: Pick<GameMap, "euclideanDistSquared">,
  bombers: readonly U[],
  tile: TileRef,
  baseOf: (bomber: U) => UnitLike | undefined,
): U[] {
  return byDistance(
    map,
    tile,
    BOMBER_RANGE,
    bombers.filter((b) => {
      const base = baseOf(b);
      return (
        b.isActive() &&
        b.targetTile() === undefined &&
        !b.isInCooldown() &&
        base !== undefined &&
        isAirBase(base)
      );
    }),
  );
}

/** Submarines that can fire at `tile` now, nearest first. */
export function readySubmarines<U extends UnitLike & Loadable>(
  map: Pick<GameMap, "euclideanDistSquared">,
  submarines: readonly U[],
  tile: TileRef,
): U[] {
  return byDistance(
    map,
    tile,
    SALVO_RANGE,
    submarines.filter((s) => s.isActive() && !s.isInCooldown()),
  );
}

interface Loadable {
  id(): number;
  isInCooldown(): boolean;
}

interface BomberLike extends UnitLike, Loadable {
  targetTile(): TileRef | undefined;
}

function byDistance<U extends UnitLike & { id(): number }>(
  map: Pick<GameMap, "euclideanDistSquared">,
  tile: TileRef,
  range: number,
  units: readonly U[],
): U[] {
  return units
    .map((unit) => ({ unit, d: map.euclideanDistSquared(unit.tile(), tile) }))
    .filter(({ d }) => d <= range * range)
    .sort((a, b) => a.d - b.d || a.unit.id() - b.unit.id())
    .map(({ unit }) => unit);
}

/** The air bases that take part in an assault on `tile`, nearest first. */
export function assaultBases<U extends UnitLike & { id(): number }>(
  map: Pick<GameMap, "euclideanDistSquared">,
  bases: readonly U[],
  tile: TileRef,
): U[] {
  return byDistance(map, tile, AIRLIFT_RANGE, bases.filter(isAirBase)).slice(
    0,
    ASSAULT_PLANES,
  );
}

/** What became of a building a strike hit, from the least to the worst: put
 *  out of service, lost a level and still stands, razed. */
export enum Harm {
  Stopped = 1,
  Broken,
  Razed,
}

/** The buildings a strike hit, by unit id, each with the worst it suffered. */
export type StrikeHits = Map<number, Harm>;

export function addHit(hits: StrikeHits, building: number, harm: Harm): void {
  if ((hits.get(building) ?? 0) < harm) hits.set(building, harm);
}

/** For a message's parameters: "id:harm id:harm". */
export function hitsToText(hits: StrikeHits): string {
  return [...hits].map(([id, harm]) => `${id}:${harm}`).join(" ");
}

export function hitsFromText(text: string): StrikeHits {
  const hits: StrikeHits = new Map();
  for (const hit of text.split(" ")) {
    const [id, harm] = hit.split(":").map(Number);
    if (harm in Harm) addHit(hits, id, harm);
  }
  return hits;
}

export function countHits(hits: StrikeHits) {
  const count = (harm: Harm) =>
    [...hits.values()].filter((h) => h === harm).length;
  return {
    stopped: count(Harm.Stopped),
    broken: count(Harm.Broken),
    razed: count(Harm.Razed),
  };
}
