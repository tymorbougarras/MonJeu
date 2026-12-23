import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type BuildableUnit,
  type PlayerBuildableUnitType,
  type PlayerProfile,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { GameView, PlayerView, UnitView } from "../../view";
import { askGrowth, canGrow } from "../BuildingGrowth";

/**
 * SovNation: what the wheel finds out by itself around a click, beyond what
 * the engine allows on that very tile: where my land meets my neighbours',
 * what could hold that border and who is the stronger there. Asked for as the
 * wheel opens, kept until it closes.
 */
export interface WheelSpot {
  /** Whether all of this is known by now. */
  looked: boolean;
  /** How the centre goes there: it stays the same while the wheel is open. */
  way?: Way;
  /** How many steps its building grows by, of how many paid for at first. */
  steps?: { n: number; of: number; sale: BuildableUnit };
  /** My land that touches each neighbour's (small IDs), nearest the click. */
  fronts: ReadonlyMap<number, TileRef>;
  /** My coast nearest the click. */
  coast: TileRef | null;
  guard: Guard | null;
  /** What a nation thinks of the others. */
  profile: PlayerProfile | null;
  growth: Growth | null;
  /** The bridge whose deck was clicked. */
  deck?: UnitView;
  /** What a click at sea is on. */
  sea?: SeaSpot;
  /** Whether soldiers land there behind the fleet: settled as it opened. */
  fleetLands?: boolean;
}

/** What the water clicked is about. */
export interface SeaSpot {
  /** A ship of a country I can fight. */
  prey: UnitView | null;
  /** The coast of such a country, where that is what the click is for. */
  coast: TileRef | null;
  /** Whether that is in a great passage. */
  strait: boolean;
}

/** My building under the click, if it can grow. */
export interface Growth {
  building: UnitView;
  /** What it costs, all steps of it. */
  sale: BuildableUnit | null;
}

/** By land, by boat (a carrier's included), or from the sky. */
export type Way = "attack" | "boat" | "air";

/** Where I would wait for a country: our border, or my coast if we share none. */
export interface Guard {
  /** Whose land is across that line (small ID), null over the sea. */
  across: number | null;
  line: TileRef;
  /** Behind that line, where a building isn't lost with the first step back. */
  post: TileRef;
  /** What can be built there. */
  sales: BuildableUnit[];
  /** The troops on both sides, when we do share a border. */
  odds: { mine: number; theirs: number } | null;
}

const GUARDS: readonly PlayerBuildableUnitType[] = [
  UnitType.DefensePost,
  UnitType.SAMLauncher,
  UnitType.CoastalBattery,
];

export function newSpot(): WheelSpot {
  return {
    looked: false,
    fronts: new Map(),
    coast: null,
    guard: null,
    profile: null,
    growth: null,
  };
}

/** Fills `spot` for a click at `tile`, `reach` tiles wide. */
export async function readSpot(
  spot: WheelSpot,
  ...at: [GameView, PlayerView, TileRef, number]
): Promise<void> {
  await lookAround(spot, ...at);
  spot.looked = true;
}

async function lookAround(
  spot: WheelSpot,
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  reach: number,
): Promise<void> {
  const owner = game.owner(tile);
  const building = owner === me ? nearestBuilding(game, me, tile, reach) : null;
  if (building !== null && canGrow(building)) {
    spot.growth = { building, sale: await askGrowth(me, building) };
  }
  const other = owner.isPlayer() && owner !== me ? (owner as PlayerView) : null;
  const mind =
    other?.type() === PlayerType.Nation
      ? other.profile()
      : Promise.resolve(null);
  const { borderTiles } = await me.borderTiles();
  const { fronts, coast } = findFronts(game, me, tile, borderTiles);
  spot.fronts = fronts;
  spot.coast = coast;
  spot.profile = await mind;
  const across =
    other !== null
      ? other.smallID()
      : owner === me
        ? nearestRival(game, me, tile, fronts, reach * HOME_FRONT)
        : null;
  if (across === null) return;
  const line = fronts.get(across) ?? coast;
  if (line === null) return;
  const guard: Guard = {
    across: fronts.has(across) ? across : null,
    line,
    post: behind(game, me, line),
    sales: [],
    odds: null,
  };
  await refreshGuard(guard, game, me);
  spot.guard = guard;
}

/** A click at home means the border this many times its reach away. */
const HOME_FRONT = 4;

/** The building of `owner` a click means: the nearest one, close enough. */
export function nearestBuilding(
  game: GameView,
  owner: PlayerView,
  tile: TileRef,
  reach: number,
  fits: (building: UnitView) => boolean = () => true,
): UnitView | null {
  let best: UnitView | null = null;
  let bestD = reach + 1;
  for (const unit of owner.units()) {
    if (!Structures.has(unit.type()) || unit.markedForDeletion() !== false) {
      continue;
    }
    const d = game.manhattanDist(unit.tile(), tile);
    if (d < bestD && fits(unit)) {
      best = unit;
      bestD = d;
    }
  }
  return best;
}

/** What changes while the wheel is open: prices, and the troops there. */
export async function refreshSpot(
  spot: WheelSpot,
  game: GameView,
  me: PlayerView,
): Promise<void> {
  const { growth, guard } = spot;
  await Promise.all([
    guard === null ? null : refreshGuard(guard, game, me),
    growth === null
      ? null
      : askGrowth(me, growth.building).then((sale) => (growth.sale = sale)),
  ]);
}

export async function refreshGuard(
  guard: Guard,
  game: GameView,
  me: PlayerView,
): Promise<void> {
  const [sales, odds] = await Promise.all([
    me.buildables(guard.post, GUARDS),
    guard.across === null
      ? null
      : game.worker.armyFront(me.id(), guard.across, guard.line),
  ]);
  guard.sales = sales;
  guard.odds = odds;
}

/** My border with each neighbour and my coast, the nearest to `tile`. */
export function findFronts(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  borderTiles: Iterable<TileRef>,
): Pick<WheelSpot, "fronts" | "coast"> {
  const map = game as unknown as GameMap;
  const mine = me.smallID();
  const fronts = new Map<number, TileRef>();
  const nearest = new Map<number, number>();
  let coast: TileRef | null = null;
  let coastD = Infinity;
  const buf: TileRef[] = [0, 0, 0, 0];
  for (const t of borderTiles) {
    // Told a moment ago: that tile may be someone else's by now.
    if (map.ownerID(t) !== mine) continue;
    const d = map.euclideanDistSquared(t, tile);
    const meets = (id: number) => {
      if (id === 0 || id === mine || d >= (nearest.get(id) ?? Infinity)) return;
      nearest.set(id, d);
      fronts.set(id, t);
    };
    const n = map.neighbors4(t, buf);
    for (let i = 0; i < n; i++) {
      if (map.isLand(buf[i]) && !map.isImpassable(buf[i])) {
        meets(map.ownerID(buf[i]));
      }
    }
    for (const far of map.frontsAcross(t)) meets(map.ownerID(far));
    if (d < coastD && map.isOceanShore(t)) {
      coast = t;
      coastD = d;
    }
  }
  return { fronts, coast };
}

/** The neighbour I could fight whose land is nearest a click at home. */
function nearestRival(
  game: GameView,
  me: PlayerView,
  tile: TileRef,
  fronts: ReadonlyMap<number, TileRef>,
  reach: number,
): number | null {
  let best: number | null = null;
  let bestD = reach * reach + 1;
  for (const [id, t] of fronts) {
    const other = game.playerBySmallID(id) as PlayerView;
    if (me.isFriendly(other)) continue;
    const d = game.euclideanDistSquared(t, tile);
    if (d < bestD) {
      best = id;
      bestD = d;
    }
  }
  return best;
}

/** How far behind the line a building goes, the best first (tiles). */
const POST_DEPTHS = [15, 8];

/** My land behind `line`, with the most of it around. */
function behind(game: GameView, me: PlayerView, line: TileRef): TileRef {
  const mine = me.smallID();
  const x0 = game.x(line);
  const y0 = game.y(line);
  const held = (x: number, y: number) =>
    game.isValidCoord(x, y) &&
    game.ownerID(game.ref(x, y)) === mine &&
    game.isLand(game.ref(x, y));
  const around = (depth: number) =>
    Array.from({ length: 16 }, (_, i) => {
      const angle = (i * Math.PI) / 8;
      return [
        Math.round(depth * Math.cos(angle)),
        Math.round(depth * Math.sin(angle)),
      ];
    });
  for (const depth of POST_DEPTHS) {
    let best: TileRef | null = null;
    let most = 0;
    for (const [dx, dy] of around(depth)) {
      if (!held(x0 + dx, y0 + dy)) continue;
      const room = around(depth - 2).filter(([ex, ey]) =>
        held(x0 + dx + ex, y0 + dy + ey),
      ).length;
      if (room > most) {
        best = game.ref(x0 + dx, y0 + dy);
        most = room;
      }
    }
    if (best !== null) return best;
  }
  return line;
}
