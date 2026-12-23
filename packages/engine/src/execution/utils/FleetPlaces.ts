import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  assignPlaces,
  Formation,
  formationPlaces,
  Place,
  SeaRoom,
  tooClose,
} from "@sovnation/engine-lib/game/Formation";
import { Game, Player, Unit } from "../../game/Game";
import { formationTile } from "./NavalFormation";

/**
 * SovNation: the places ships take on the sea (engine-lib/game/Formation.ts),
 * clear of each other's and of those its owner's other ships already have.
 */

/** Other ships' posts are looked at this close to the spot (tiles). */
const POSTS_AROUND = 160;
/** A ship this close to its post lies there (tiles). */
const LIES_AT = 8;
/** A fleet this close to where it is sent keeps facing up. */
const FACING_FROM = 6;

function roomOn(mg: Game, sea: number | null): SeaRoom {
  return (x, y) => {
    if (!mg.isValidCoord(x, y)) return -1;
    const tile = mg.ref(x, y);
    if (!mg.isWater(tile) || mg.isClosedWater(tile)) return -1;
    if (sea !== null && !mg.hasWaterComponent(tile, sea)) return -1;
    return mg.magnitude(tile);
  };
}

/** The posts its other ships keep near there. */
function postsNear(
  mg: Game,
  owner: Player,
  spot: TileRef,
  except: ReadonlySet<Unit>,
): Place[] {
  const posts: Place[] = [];
  for (const ship of owner.units(
    UnitType.Warship,
    UnitType.AircraftCarrier,
    UnitType.Submarine,
  )) {
    if (except.has(ship) || !ship.isActive()) continue;
    const post = ship.warshipState().patrolTile;
    if (post === undefined || !mg.isValidRef(post)) continue;
    if (mg.manhattanDist(post, spot) > POSTS_AROUND) continue;
    const [x, y] = [mg.x(post), mg.y(post)];
    const vx = x - mg.x(ship.tile());
    const vy = y - mg.y(ship.tile());
    const far = Math.sqrt(vx * vx + vy * vy);
    const { cosine, sine } = mg.sea().bowOf(ship);
    // It lies there as it came, or as it comes.
    posts.push(
      far < LIES_AT
        ? { x, y, dx: cosine, dy: sine }
        : { x, y, dx: vx / far, dy: vy / far },
    );
  }
  return posts;
}

/**
 * Where each of `ships`, sent together to `spot`, takes post: in `formation`,
 * facing the way they come. A ship alone takes the very spot, when it is free.
 */
export function fleetPosts(
  mg: Game,
  owner: Player,
  ships: readonly Unit[],
  spot: TileRef,
  formation: Formation = "line",
): TileRef[] {
  if (ships.length === 0) return [];
  const center = formationTile(mg, spot, 0, 0);
  const sea = mg.getWaterComponent(center);
  const cx = mg.x(center);
  const cy = mg.y(center);
  let mx = 0;
  let my = 0;
  for (const s of ships) {
    mx += mg.x(s.tile());
    my += mg.y(s.tile());
  }
  const vx = cx - mx / ships.length;
  const vy = cy - my / ships.length;
  const far = Math.sqrt(vx * vx + vy * vy);
  const at = {
    x: cx,
    y: cy,
    fx: far < FACING_FROM ? 0 : vx / far,
    fy: far < FACING_FROM ? -1 : vy / far,
  };
  const types = ships.map((s) => s.type());
  const posts = postsNear(mg, owner, center, new Set(ships));
  // Into the ice, or anywhere nobody lies: there.
  if (ships.length === 1 && !posts.some((p) => tooClose(p, cx, cy))) {
    return [center];
  }
  const places = formationPlaces(
    formation,
    types,
    at,
    roomOn(mg, sea),
    posts,
    ships.length === 1 ? 0 : undefined,
  );
  const mine = assignPlaces(
    ships.map((s) => ({
      x: mg.x(s.tile()),
      y: mg.y(s.tile()),
      type: s.type(),
    })),
    places,
    types,
  );
  return eachItsOwn(
    mg,
    center,
    mine.map((j) => places[j] ?? null),
  );
}

/** Where `count` ships of `type` bought for `spot` take post. */
export function nextPosts(
  mg: Game,
  owner: Player,
  type: UnitType,
  spot: TileRef,
  count: number,
): TileRef[] {
  const center = formationTile(mg, spot, 0, 0);
  const posts = postsNear(mg, owner, center, new Set());
  if (
    count === 1 &&
    !posts.some((p) => tooClose(p, mg.x(center), mg.y(center)))
  ) {
    return [center];
  }
  const places = formationPlaces(
    "line",
    new Array<UnitType>(count).fill(type),
    { x: mg.x(center), y: mg.y(center), fx: 0, fy: -1 },
    roomOn(mg, mg.getWaterComponent(center)),
    posts,
    count === 1 ? 0 : undefined,
  );
  return eachItsOwn(mg, center, places);
}

/** Closer than that, ships without a place of their own take any water. */
const CROWDED_SPACING = 3;
const CROWDED_SLOTS = 60;

/**
 * The tiles of these places. Where a pond or a strait has no room for all, the
 * others lie as close as they must, but never two on one tile.
 */
function eachItsOwn(
  mg: Game,
  center: TileRef,
  places: ReadonlyArray<Place | null>,
): TileRef[] {
  const used = new Set<TileRef>();
  const tiles = places.map((p) => {
    if (p === null) return null;
    const tile = mg.ref(Math.round(p.x), Math.round(p.y));
    used.add(tile);
    return tile;
  });
  let slot = 0;
  return tiles.map((tile) => {
    if (tile !== null) return tile;
    while (slot < CROWDED_SLOTS) {
      const beside = formationTile(mg, center, slot++, CROWDED_SPACING);
      if (used.has(beside)) continue;
      used.add(beside);
      return beside;
    }
    return center;
  });
}
