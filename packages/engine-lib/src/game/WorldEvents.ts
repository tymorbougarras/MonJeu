import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { earthX, earthY, noise } from "./ClimateCells";
import type { ResourceType } from "./Resources";
import { riversOf } from "./Rivers";
import { YEAR_TICKS, yearTickAt } from "./Seasons";

/**
 * SovNation world events ("faits divers"): pirates, hurricanes, heatwaves…
 * strike the real regions known for them, one every few minutes. They hit a
 * ZONE, never a chosen player, are announced a few seconds ahead, and stay
 * mild: noticeable, never crippling. Each one is shared by the engine (the
 * effects) and the client (the animation and the notification).
 *
 * Those of the weather belong to the seasons (Seasons.ts): hurricanes in the
 * autumn, droughts at the end of the summer, each region in its own months.
 * They happen in every game with seasons, and are what makes one year unlike
 * the next: they close land to attacks, open rivers and straits to armies,
 * and hold ships and planes. The others only happen where the host asks for
 * world events.
 *
 * Regions are given in degrees and placed on the Earth map (World 4000); on
 * any other map there are no events. Radii are in World 4000 tiles and scale
 * with the map.
 */
export enum WorldEventKind {
  Pirates,
  SeaStorm,
  Hurricane,
  Heatwave,
  Drought,
  Flood,
  GreatCold,
  Earthquake,
  Volcano,
  ForestFire,
  ResourceBoom,
  MarketCrash,
  Epidemic,
  PortStrike,
  Tsunami,
  Sandstorm,
  SeaIce,
  Coup,
  NewDeposit,
  Locusts,
}

/** What a WorldEvent update tells the client. */
export enum WorldEventPhase {
  Warning,
  Strike,
  End,
}

/** The resource sites that are fields. */
const CROPS: readonly ResourceType[] = [
  UnitType.GrainFields,
  UnitType.Plantation,
];

export interface WorldEventRegion {
  /** Key under world_event.region in the language files. */
  name: string;
  lon: number;
  lat: number;
  /** How far (degrees) from that point the centre may land. */
  spread: number;
  /** The months it can happen in, 1 for January, both included; those of an
   *  event of the seasons. */
  months?: readonly [first: number, last: number];
  /** How far (degrees) a storm travels while it rages. */
  travels?: readonly [east: number, north: number];
}

/** What closes land to every attack that comes on foot. */
export enum ClosedBy {
  Flood,
  Sandstorm,
  Fire,
}

export interface WorldEventInfo {
  /** Key under world_event in the language files. */
  key: string;
  /** One of the seasons': see WorldEventRegion.months. */
  seasonal?: true;
  /** No attack on foot takes land in the zone. */
  closes?: ClosedBy;
  /** What becomes of the water in the zone: ice, or in the rivers none. Ships
   *  can't pass, armies walk over. */
  water?: "ice" | "dry";
  /** The farms in the zone lose the harvest of the year. */
  ruinsHarvest?: true;
  /** Resource sites of these kinds in the zone stop while it lasts. */
  stopsSites?: readonly ResourceType[];
  /** Where the centre must stand. */
  surface: "land" | "sea" | "any";
  regions: readonly WorldEventRegion[];
  /** Radius in World 4000 tiles. 0 for an event that hits everyone. */
  radius: number;
  seconds: number;
  /** Relative odds of being drawn. */
  weight: number;
  /** Good news for whoever is there. */
  positive?: boolean;
  /** Earliest minute of play it can happen. */
  notBeforeMinute?: number;
  /** Share of troop growth lost by the land inside the zone. */
  regenLoss?: number;
  /** Share of gold income lost by the land inside the zone (negative: gained). */
  incomeLoss?: number;
  /** Share of troops lost over the whole event by the land inside the zone. */
  troopLoss?: number;
  /** March speed of armies inside the zone (1 = normal). */
  armySpeed?: number;
  /** Within so many World 4000 tiles of its centre no soldier walks: those
   *  caught there wait until it has gone by. */
  eye?: number;
  /** Planes can't take off from or land in the zone. */
  groundsAir?: boolean;
  /** Ports in the zone send no trade ships. */
  closesPorts?: boolean;
  /** Health per second lost by warships, carriers and submarines in the zone. */
  shipDamage?: number;
  /** Share of their troops transports in the zone lose every second. */
  transportLoss?: number;
  /** Odds (1 in n per second) that a trade ship in the zone is lost. */
  tradeShipLossOdds?: number;
  /** Structures in the zone it damages: a level lost, or out of service. */
  structureHits?: number;
  /** Only structures on the shore are hit. */
  shoreOnly?: boolean;
  /** Resource sites in the zone pay this many times more. */
  resourceBoost?: number;
  /** Share of everyone's gold lost when it strikes. */
  goldShock?: number;
  /** Land near the centre breaks away from its owner when it strikes. */
  revolt?: boolean;
}

const r = (
  name: string,
  lon: number,
  lat: number,
  spread: number,
  months?: readonly [number, number],
  travels?: readonly [number, number],
): WorldEventRegion => ({ name, lon, lat, spread, months, travels });

/** Seconds between two events, drawn in [MIN, MAX). */
export const WORLD_EVENT_MIN_GAP_SECONDS = 180;
export const WORLD_EVENT_MAX_GAP_SECONDS = 300;
/** The first event, counted from the end of the spawn phase. */
export const WORLD_EVENT_FIRST_SECONDS = 240;
/** The same for the events of the seasons, over the whole Earth: a country
 *  meets one every ten minutes or so. */
export const SEASON_EVENT_MIN_GAP_SECONDS = 50;
export const SEASON_EVENT_MAX_GAP_SECONDS = 90;
export const SEASON_EVENT_FIRST_SECONDS = 360;
export const SEASON_EVENT_MAX_ACTIVE = 3;
/** How long before it strikes an event is announced. */
export const WORLD_EVENT_WARNING_TICKS = 50;
/** Ticks between the moment an event freezes or dries water (or lets it go)
 *  and the moment that water is closed (or open) to all. */
export const WATER_TURNS_TICKS = 3;
/** The weather never brings a warship, a submarine or a carrier below this
 *  share of its hull. */
export const WEATHER_HULL_FLOOR = 0.3;
/** Most events running at once. */
export const WORLD_EVENT_MAX_ACTIVE = 2;
/** WorldEventInfo.eye of the storms that travel: over any place in less than
 *  half a minute. */
const STORM_EYE = 25;
/** A coup takes at most this share of its victim's land. */
export const COUP_MAX_SHARE = 0.02;
/** Radius (tiles) of the land a coup takes. */
export const COUP_RADIUS = 12;

export const WORLD_EVENTS: Readonly<Record<WorldEventKind, WorldEventInfo>> = {
  [WorldEventKind.Pirates]: {
    key: "pirates",
    surface: "sea",
    regions: [
      r("somalia", 51, 11, 4),
      r("malacca", 99, 4, 2),
      r("gulf_of_guinea", 3, 2, 4),
    ],
    radius: 60,
    seconds: 120,
    weight: 3,
    tradeShipLossOdds: 8,
    transportLoss: 0.02,
  },
  [WorldEventKind.SeaStorm]: {
    key: "sea_storm",
    seasonal: true,
    surface: "sea",
    // The storms of the winter, from west to east.
    regions: [
      r("north_atlantic", -38, 49, 6, [10, 3], [22, 5]),
      r("north_sea", -8, 58, 3, [10, 3], [14, -1]),
      r("us_east_coast", -72, 37, 3, [11, 3], [12, 8]),
      r("mediterranean", 5, 40, 3, [11, 2], [14, -4]),
      r("north_pacific", 165, 44, 6, [10, 3], [12, 3]),
      r("japan", 134, 40, 2, [11, 2], [12, 2]),
      r("south_atlantic", -45, -44, 6, [4, 9], [24, 2]),
      r("south_africa", 12, -38, 3, [5, 9], [18, 1]),
      r("south_australia", 128, -38, 4, [5, 9], [22, -2]),
    ],
    radius: 70,
    seconds: 90,
    weight: 3,
    eye: STORM_EYE,
    groundsAir: true,
    shipDamage: 4,
    transportLoss: 0.015,
    tradeShipLossOdds: 20,
  },
  [WorldEventKind.Hurricane]: {
    key: "hurricane",
    seasonal: true,
    surface: "sea",
    regions: [
      r("caribbean", -62, 15, 2, [6, 11], [-20, 6]),
      r("florida", -72, 23, 2, [6, 11], [-10, 9]),
      r("bay_of_bengal", 89, 13, 2, [10, 12], [-3, 10]),
      r("philippines", 134, 12, 3, [6, 12], [-18, 5]),
      r("china_coast", 131, 20, 2, [7, 10], [-14, 6]),
      r("japan", 132, 24, 2, [8, 10], [6, 14]),
      r("madagascar", 58, -16, 2, [12, 4], [-20, -4]),
      r("western_australia", 124, -14, 2, [12, 4], [-8, -11]),
    ],
    radius: 50,
    seconds: 90,
    weight: 3,
    eye: STORM_EYE,
    groundsAir: true,
    closesPorts: true,
    shipDamage: 6,
    transportLoss: 0.02,
    tradeShipLossOdds: 15,
  },
  [WorldEventKind.Heatwave]: {
    key: "heatwave",
    surface: "land",
    regions: [
      r("europe", 8, 46, 8),
      r("india", 78, 22, 6),
      r("sahel", 5, 15, 10),
    ],
    radius: 90,
    seconds: 120,
    weight: 3,
    regenLoss: 0.3,
  },
  [WorldEventKind.Drought]: {
    key: "drought",
    seasonal: true,
    surface: "land",
    regions: [
      r("europe", 9, 49, 4, [7, 9]),
      r("eastern_europe", 27, 48, 4, [7, 9]),
      r("volga", 44, 50, 3, [7, 9]),
      r("us_midwest", -92, 38, 4, [7, 9]),
      r("texas", -101, 31, 3, [6, 9]),
      r("india", 80, 25, 4, [3, 5]),
      r("china", 112, 30, 4, [11, 2]),
      r("southeast_asia", 102, 17, 3, [1, 4]),
      r("iraq", 43, 34, 2, [6, 9]),
      r("egypt", 32, 26, 3, [4, 7]),
      r("niger", 3, 14, 4, [1, 5]),
      r("central_africa", 21, 2, 4, [1, 3]),
      r("zambezi", 27, -16, 3, [8, 11]),
      r("amazon", -61, -4, 5, [8, 11]),
      r("argentina", -58, -30, 3, [1, 3]),
    ],
    radius: 80,
    seconds: 150,
    weight: 4,
    water: "dry",
    ruinsHarvest: true,
    stopsSites: CROPS,
  },
  [WorldEventKind.Flood]: {
    key: "flood",
    seasonal: true,
    surface: "land",
    // The rivers the monsoons (Rivers.ts) don't already flood every year.
    regions: [
      r("mississippi", -91, 35, 3, [3, 6]),
      r("europe", 9, 50, 3, [1, 3]),
      r("eastern_europe", 27, 47, 3, [3, 5]),
      r("volga", 46, 54, 3, [4, 5]),
      r("egypt", 32, 25, 3, [8, 10]),
      r("iraq", 44, 33, 2, [3, 5]),
      r("niger", 4, 13, 3, [8, 10]),
      r("central_africa", 21, 1, 3, [10, 12]),
      r("zambezi", 29, -16, 3, [1, 4]),
      r("argentina", -58, -30, 3, [2, 5]),
    ],
    radius: 60,
    seconds: 90,
    weight: 3,
    closes: ClosedBy.Flood,
    ruinsHarvest: true,
    stopsSites: CROPS,
    armySpeed: 0.45,
  },
  [WorldEventKind.GreatCold]: {
    key: "great_cold",
    surface: "land",
    regions: [
      r("siberia", 100, 62, 15),
      r("canada", -100, 57, 12),
      r("scandinavia", 20, 64, 5),
    ],
    radius: 100,
    seconds: 120,
    weight: 2,
    regenLoss: 0.25,
    armySpeed: 0.5,
  },
  [WorldEventKind.Earthquake]: {
    key: "earthquake",
    surface: "land",
    regions: [
      r("japan", 138, 37, 3),
      r("turkey", 35, 39, 4),
      r("chile", -71, -30, 4),
      r("california", -119, 36, 3),
      r("indonesia", 110, -7, 5),
    ],
    radius: 45,
    seconds: 20,
    weight: 2,
    troopLoss: 0.04,
    structureHits: 2,
  },
  [WorldEventKind.Volcano]: {
    key: "volcano",
    surface: "land",
    regions: [
      r("iceland", -19, 64, 2),
      r("indonesia", 115, -8, 6),
      r("italy", 15, 40, 2),
    ],
    radius: 110,
    seconds: 90,
    weight: 1,
    groundsAir: true,
    regenLoss: 0.1,
  },
  [WorldEventKind.ForestFire]: {
    key: "forest_fire",
    seasonal: true,
    surface: "land",
    regions: [
      r("california", -120, 38, 2, [7, 11]),
      r("canada", -116, 56, 6, [5, 8]),
      r("mediterranean", 21, 39, 3, [6, 9]),
      r("spain", -6, 40, 2, [6, 9]),
      r("siberia", 112, 60, 10, [6, 8]),
      r("amazon", -58, -8, 5, [8, 10]),
      r("central_africa", 20, -8, 4, [6, 9]),
      r("australia", 148, -34, 3, [11, 3]),
      r("chile", -71, -36, 1, [12, 3]),
    ],
    radius: 32,
    seconds: 60,
    weight: 3,
    closes: ClosedBy.Fire,
    ruinsHarvest: true,
    stopsSites: [...CROPS, UnitType.LumberCamp],
  },
  [WorldEventKind.ResourceBoom]: {
    key: "resource_boom",
    surface: "land",
    // Drawn from the resource regions instead (see WorldEventsExecution).
    regions: [],
    radius: 70,
    seconds: 120,
    weight: 2,
    positive: true,
    // Sites already pay 5x since the balance pass: a softer boom.
    resourceBoost: 1.5,
  },
  [WorldEventKind.MarketCrash]: {
    key: "market_crash",
    surface: "any",
    regions: [],
    radius: 0,
    seconds: 10,
    weight: 0.5,
    notBeforeMinute: 20,
    goldShock: 0.1,
  },
  [WorldEventKind.Epidemic]: {
    key: "epidemic",
    surface: "land",
    regions: [
      r("india", 80, 22, 7),
      r("west_africa", -5, 9, 6),
      r("southeast_asia", 105, 15, 6),
      r("europe", 10, 48, 8),
      r("china", 113, 30, 6),
    ],
    radius: 70,
    seconds: 120,
    weight: 2,
    troopLoss: 0.06,
    regenLoss: 0.2,
  },
  [WorldEventKind.PortStrike]: {
    key: "port_strike",
    surface: "any",
    regions: [
      r("north_sea", 3, 52, 4),
      r("us_east_coast", -74, 40, 4),
      r("china_coast", 121, 30, 4),
    ],
    radius: 80,
    seconds: 90,
    weight: 2,
    closesPorts: true,
  },
  [WorldEventKind.Tsunami]: {
    key: "tsunami",
    surface: "sea",
    regions: [
      r("japan", 143, 38, 3),
      r("indonesia", 95, 3, 4),
      r("chile", -74, -33, 3),
    ],
    radius: 60,
    seconds: 20,
    weight: 1,
    structureHits: 2,
    shoreOnly: true,
    shipDamage: 30,
    troopLoss: 0.02,
  },
  [WorldEventKind.Sandstorm]: {
    key: "sandstorm",
    seasonal: true,
    surface: "land",
    regions: [
      r("sahara", 8, 24, 7, [2, 6]),
      r("egypt", 28, 26, 3, [3, 5]),
      r("sahel", 8, 16, 7, [11, 3]),
      r("arabia", 47, 23, 5, [5, 8]),
      r("iraq", 44, 32, 2, [5, 8]),
      r("turkmenistan", 60, 40, 3, [5, 9]),
      r("gobi", 105, 42, 5, [3, 5]),
      r("australia", 132, -25, 5, [9, 12]),
    ],
    radius: 60,
    seconds: 60,
    weight: 3,
    closes: ClosedBy.Sandstorm,
    armySpeed: 0.5,
    groundsAir: true,
  },
  [WorldEventKind.SeaIce]: {
    key: "sea_ice",
    seasonal: true,
    surface: "sea",
    // Narrow seas that stay open in a common winter.
    regions: [
      r("denmark", 11.5, 55.7, 1, [12, 3]),
      r("channel", 1.5, 51, 0.6, [1, 2]),
      r("bosphorus", 28.7, 40.8, 0.6, [1, 2]),
      r("azov", 36.5, 45.2, 0.6, [12, 3]),
      r("great_lakes", -82.6, 42.6, 1, [12, 3]),
      r("us_east_coast", -73.5, 41, 0.8, [1, 2]),
      r("yellow_sea", 121, 38.6, 1, [12, 2]),
      r("japan", 140.6, 41.4, 0.8, [1, 2]),
      r("scotland", -5.5, 55.5, 1, [1, 2]),
      r("magellan", -70, -53.4, 1, [6, 9]),
    ],
    radius: 36,
    seconds: 120,
    weight: 3,
    water: "ice",
  },
  [WorldEventKind.Coup]: {
    key: "coup",
    surface: "land",
    regions: [
      r("sahel", 0, 15, 10),
      r("central_america", -87, 14, 3),
      r("central_africa", 20, 5, 6),
    ],
    radius: COUP_RADIUS,
    seconds: 30,
    weight: 1,
    revolt: true,
  },
  [WorldEventKind.NewDeposit]: {
    key: "new_deposit",
    surface: "land",
    regions: [
      r("siberia", 100, 62, 15),
      r("canada", -110, 60, 12),
      r("australia", 130, -25, 10),
      r("brazil", -55, -10, 10),
      r("sahara", 5, 25, 10),
      r("alaska", -150, 64, 5),
    ],
    radius: 40,
    seconds: 180,
    weight: 2,
    positive: true,
    incomeLoss: -0.3,
  },
  [WorldEventKind.Locusts]: {
    key: "locusts",
    surface: "land",
    regions: [
      r("east_africa", 40, 8, 6),
      r("sahel", 5, 15, 8),
      r("middle_east", 45, 25, 6),
    ],
    radius: 80,
    seconds: 90,
    weight: 2,
    incomeLoss: 0.2,
    regenLoss: 0.15,
    ruinsHarvest: true,
    stopsSites: CROPS,
  },
};

export const WORLD_EVENT_KINDS: readonly WorldEventKind[] = Object.keys(
  WORLD_EVENTS,
).map((k) => Number(k) as WorldEventKind);

/** An event drawn by the engine: announced at warnAt, striking at startAt. */
export interface ActiveWorldEvent {
  /** Sequence number, unique in a game. */
  id: number;
  kind: WorldEventKind;
  /** Index into the kind's regions (or the resource region for a boom). */
  region: number;
  /** The centre, as it strikes; meaningless when radius is 0. */
  tile: TileRef;
  /** The centre at its end, for a storm that travels. */
  to?: TileRef;
  /** In tiles of this map. */
  radius: number;
  warnAt: number;
  startAt: number;
  endAt: number;
}

/** Degrees to a tile of the Earth map. */
export function lonLatToTile(map: GameMap, lon: number, lat: number): TileRef {
  const w = map.width();
  const h = map.height();
  const x = Math.floor(earthX(lon) * w);
  const y = Math.max(0, Math.min(h - 1, Math.floor(earthY(lat) * h)));
  return map.ref(((x % w) + w) % w, y);
}

/** A World 4000 radius in tiles of `map`. */
export function scaledRadius(map: { width(): number }, radius: number): number {
  return Math.max(1, Math.round((radius * map.width()) / 4120));
}

/** Whether an event put at `tile` by hand has any of the land, or of the
 *  water, it strikes in its zone. */
export function findsGround(
  map: GameMap,
  kind: WorldEventKind,
  tile: TileRef,
): boolean {
  const { surface, radius } = WORLD_EVENTS[kind];
  if (surface === "any" || radius === 0) return true;
  const land = surface === "land";
  if (map.isLand(tile) === land) return true;
  const r = scaledRadius(map, radius);
  // A coast is never missed by more than this.
  const step = Math.max(1, Math.round(r / 16));
  const [cx, cy, w] = [map.x(tile), map.y(tile), map.width()];
  for (
    let y = Math.max(0, cy - r);
    y <= cy + r && y < map.height();
    y += step
  ) {
    for (let x = cx - r; x <= cx + r; x += step) {
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > r * r) continue;
      if (map.isLand(map.ref(((x % w) + w) % w, y)) === land) return true;
    }
  }
  return false;
}

/**
 * Where the centre of `event` is at `tick`: a storm crosses its sea at an
 * even pace, by the short way round.
 */
export function eventCentre(
  map: GameMap,
  event: Pick<ActiveWorldEvent, "tile" | "to" | "startAt" | "endAt">,
  tick: number,
): TileRef {
  const { tile, to, startAt, endAt } = event;
  if (to === undefined || tick <= startAt) return tile;
  if (tick >= endAt) return to;
  const w = map.width();
  let dx = map.x(to) - map.x(tile);
  if (dx > w / 2) dx -= w;
  else if (dx < -w / 2) dx += w;
  const dy = map.y(to) - map.y(tile);
  const gone = (tick - startAt) / (endAt - startAt);
  const x = map.x(tile) + Math.round(dx * gone);
  return map.ref(((x % w) + w) % w, map.y(tile) + Math.round(dy * gone));
}

/** Whether `tile` lies in the zone of `event` while it rages at `tick`. Of a
 *  flood, only the banks it covers, less what a bridge keeps dry. */
export function inWorldEvent(
  map: GameMap,
  event: ActiveWorldEvent,
  tile: TileRef,
  tick: number,
): boolean {
  return event.kind === WorldEventKind.Flood && event.radius !== 0
    ? inFlood(map, event, tile, tick) && !map.isCauseway(tile)
    : inZone(map, event, tile, tick);
}

/** Whether the flood `event` covers `tile` at `tick`, bridge or not. */
export function inFlood(
  map: GameMap,
  event: ActiveWorldEvent,
  tile: TileRef,
  tick: number,
): boolean {
  if (!map.isLand(tile) || !inZone(map, event, tile, tick)) return false;
  const rivers = riversOf(map);
  const rank = rivers.rank(rivers.cellOf(tile));
  return rank !== 0 && rank <= FLOOD_RANK;
}

function inZone(
  map: GameMap,
  event: ActiveWorldEvent,
  tile: TileRef,
  tick: number,
): boolean {
  if (tick < event.startAt || tick >= event.endAt) return false;
  if (event.radius === 0) return true;
  const centre = eventCentre(map, event, tick);
  return map.euclideanDistSquared(centre, tile) <= event.radius * event.radius;
}

/** Banks up to that rank (Rivers.ts) are under water in a flood. */
export const FLOOD_RANK = 3;

/** Whether only a bridge keeps the land at `tile` out of a flood that rages
 *  there. */
export function sparedByBridge(
  map: GameMap,
  events: readonly ActiveWorldEvent[],
  tile: TileRef,
  tick: number,
): boolean {
  return (
    map.isCauseway(tile) &&
    events.some(
      (e) => e.kind === WorldEventKind.Flood && inFlood(map, e, tile, tick),
    )
  );
}

/** The event that closes the land at `tile` to attacks on foot, if any. */
export function closingEventAt(
  map: GameMap,
  events: readonly ActiveWorldEvent[],
  tile: TileRef,
  tick: number,
): ActiveWorldEvent | null {
  for (const e of events) {
    if (WORLD_EVENTS[e.kind].closes === undefined) continue;
    if (inWorldEvent(map, e, tile, tick)) return e;
  }
  return null;
}

/** Tiles by which the edge of a frozen or dried zone wanders. */
const RAGGED_EDGE = 5;

/**
 * The tiles of the half-size map whose water `event` turns to ice, or whose
 * river it empties; none for any other event. A pure function of the event,
 * for the engine and the screens alike.
 */
export function waterOf(map: GameMap, event: ActiveWorldEvent): TileRef[] {
  const kind = WORLD_EVENTS[event.kind].water;
  if (kind === undefined) return [];
  const rivers = riversOf(map);
  const { width, height } = rivers;
  const x0 = map.x(event.tile);
  const y0 = map.y(event.tile);
  const r = event.radius;
  const out: TileRef[] = [];
  for (let cy = (y0 - r) >> 1; cy <= (y0 + r) >> 1; cy++) {
    if (cy < 0 || cy >= height) continue;
    for (let x = (x0 - r) >> 1; x <= (x0 + r) >> 1; x++) {
      const cx = ((x % width) + width) % width;
      const dx = x * 2 - x0;
      const dy = cy * 2 - y0;
      const reach = r - RAGGED_EDGE * (0.5 + 0.5 * noise(cx >> 1, cy >> 1));
      if (dx * dx + dy * dy > reach * reach) continue;
      const cell = cy * width + cx;
      if (kind === "dry" ? !rivers.isRiver(cell) : !hasWater(map, cx, cy)) {
        continue;
      }
      out.push(cell);
    }
  }
  return out;
}

function hasWater(map: GameMap, cx: number, cy: number): boolean {
  for (let i = 0; i < 4; i++) {
    const x = cx * 2 + (i & 1);
    const y = cy * 2 + (i >> 1);
    if (map.isValidCoord(x, y) && map.isWater(map.ref(x, y))) return true;
  }
  return false;
}

/** Whether a region is in its season for its event at that tick. */
export function inSeason(
  region: WorldEventRegion,
  ticks: number,
  shift = 0,
): boolean {
  if (region.months === undefined) return true;
  const [first, last] = region.months;
  const month = 1 + Math.floor((yearTickAt(ticks, shift) * 12) / YEAR_TICKS);
  return first <= last
    ? month >= first && month <= last
    : month >= first || month <= last;
}

/**
 * The product of one effect's factor over every raging event that covers
 * `tile` (1 where none does). For armySpeed only.
 */
export function worldEventArmySpeed(
  map: GameMap,
  events: readonly ActiveWorldEvent[],
  tile: TileRef,
  tick: number,
): number {
  let speed = 1;
  for (const e of events) {
    const s = WORLD_EVENTS[e.kind].armySpeed;
    if (s !== undefined && inWorldEvent(map, e, tile, tick)) speed *= s;
  }
  return speed;
}

/** The ticks before the weather lets planes fly at `tile` again, 0 when it does. */
export function skyShutFor(
  map: GameMap,
  events: readonly ActiveWorldEvent[],
  tile: TileRef,
  tick: number,
): number {
  let until = tick;
  for (const e of events) {
    if (e.endAt <= until || !WORLD_EVENTS[e.kind].groundsAir) continue;
    if (inWorldEvent(map, e, tile, tick)) until = e.endAt;
  }
  return until - tick;
}

/** Whether some raging event with `flag` covers `tile`. */
export function worldEventFlagAt(
  map: GameMap,
  events: readonly ActiveWorldEvent[],
  tile: TileRef,
  tick: number,
  flag: "groundsAir" | "closesPorts",
): boolean {
  for (const e of events) {
    if (WORLD_EVENTS[e.kind][flag] && inWorldEvent(map, e, tile, tick)) {
      return true;
    }
  }
  return false;
}
