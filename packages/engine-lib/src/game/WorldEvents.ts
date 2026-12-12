import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";

/**
 * SovNation world events ("faits divers"): pirates, hurricanes, heatwaves…
 * strike the real regions known for them, one every few minutes. They hit a
 * ZONE, never a chosen player, are announced a few seconds ahead, and stay
 * mild: noticeable, never crippling. Each one is shared by the engine (the
 * effects) and the client (the animation and the notification).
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

export interface WorldEventRegion {
  /** Key under world_event.region in the language files. */
  name: string;
  lon: number;
  lat: number;
  /** How far (degrees) from that point the centre may land. */
  spread: number;
}

export interface WorldEventInfo {
  /** Key under world_event in the language files. */
  key: string;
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
  /** Structures in the zone that lose a level when it strikes. */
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
): WorldEventRegion => ({ name, lon, lat, spread });

/** Seconds between two events, drawn in [MIN, MAX). */
export const WORLD_EVENT_MIN_GAP_SECONDS = 180;
export const WORLD_EVENT_MAX_GAP_SECONDS = 300;
/** The first event, counted from the end of the spawn phase. */
export const WORLD_EVENT_FIRST_SECONDS = 240;
/** How long before it strikes an event is announced. */
export const WORLD_EVENT_WARNING_TICKS = 50;
/** Most events running at once. */
export const WORLD_EVENT_MAX_ACTIVE = 2;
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
    surface: "sea",
    regions: [
      r("north_atlantic", -35, 50, 10),
      r("north_pacific", -160, 42, 12),
      r("south_atlantic", -25, -42, 10),
    ],
    radius: 80,
    seconds: 60,
    weight: 3,
    shipDamage: 4,
    transportLoss: 0.015,
    tradeShipLossOdds: 20,
  },
  [WorldEventKind.Hurricane]: {
    key: "hurricane",
    surface: "any",
    regions: [
      r("florida", -80, 26, 3),
      r("caribbean", -72, 18, 5),
      r("bay_of_bengal", 89, 19, 4),
      r("philippines", 125, 13, 4),
    ],
    radius: 55,
    seconds: 45,
    weight: 3,
    regenLoss: 0.5,
    incomeLoss: 0.3,
    shipDamage: 6,
    transportLoss: 0.02,
    tradeShipLossOdds: 15,
    structureHits: 1,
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
    surface: "land",
    regions: [
      r("east_africa", 40, 5, 6),
      r("australia", 134, -25, 8),
      r("california", -119, 37, 3),
      r("sahel", 5, 15, 10),
    ],
    radius: 90,
    seconds: 150,
    weight: 2,
    incomeLoss: 0.25,
    regenLoss: 0.15,
  },
  [WorldEventKind.Flood]: {
    key: "flood",
    surface: "land",
    regions: [
      r("south_asia", 88, 24, 4),
      r("china", 113, 30, 5),
      r("mississippi", -91, 35, 4),
    ],
    radius: 70,
    seconds: 90,
    weight: 2,
    incomeLoss: 0.3,
    armySpeed: 0.6,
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
    surface: "land",
    regions: [
      r("california", -121, 38, 3),
      r("australia", 148, -34, 4),
      r("mediterranean", 20, 39, 8),
      r("siberia", 110, 60, 15),
      r("amazon", -60, -8, 8),
    ],
    radius: 50,
    seconds: 60,
    weight: 2,
    incomeLoss: 0.25,
    troopLoss: 0.02,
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
    surface: "land",
    regions: [
      r("sahara", 10, 23, 10),
      r("arabia", 47, 23, 5),
      r("gobi", 105, 43, 6),
    ],
    radius: 90,
    seconds: 90,
    weight: 2,
    armySpeed: 0.5,
    incomeLoss: 0.1,
  },
  [WorldEventKind.SeaIce]: {
    key: "sea_ice",
    surface: "sea",
    regions: [
      r("baltic", 20, 58, 3),
      r("bering", -175, 60, 5),
      r("hudson", -85, 60, 4),
    ],
    radius: 70,
    seconds: 150,
    weight: 1,
    closesPorts: true,
    shipDamage: 2,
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
  /** The centre; meaningless when radius is 0. */
  tile: TileRef;
  /** In tiles of this map. */
  radius: number;
  warnAt: number;
  startAt: number;
  endAt: number;
}

/**
 * Degrees to a tile of the Earth map. The map is a plate carrée cut a little
 * west of the antimeridian, measured on its thumbnail (1030×515).
 */
export function lonLatToTile(map: GameMap, lon: number, lat: number): TileRef {
  const tx = 2.86 * (lon + 180) - 44;
  const ty = 266 - 2.99 * lat;
  const w = map.width();
  const h = map.height();
  let x = Math.floor((tx * w) / 1030);
  x = ((x % w) + w) % w;
  const y = Math.max(0, Math.min(h - 1, Math.floor((ty * h) / 515)));
  return map.ref(x, y);
}

/** A World 4000 radius in tiles of `map`. */
export function scaledRadius(map: { width(): number }, radius: number): number {
  return Math.max(1, Math.round((radius * map.width()) / 4120));
}

/** Whether `tile` lies in the zone of `event` while it rages at `tick`. */
export function inWorldEvent(
  map: GameMap,
  event: ActiveWorldEvent,
  tile: TileRef,
  tick: number,
): boolean {
  if (tick < event.startAt || tick >= event.endAt) return false;
  if (event.radius === 0) return true;
  return (
    map.euclideanDistSquared(event.tile, tile) <= event.radius * event.radius
  );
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
