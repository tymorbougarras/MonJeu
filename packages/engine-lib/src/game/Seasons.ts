import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { cosTurn, exp } from "../DetMath";

/**
 * SovNation seasons: the one place that knows what time of the year it is,
 * and what the cold does where. The engine's rules, the nations, the screen
 * and the drawings all read it: what is drawn is what applies.
 *
 * A year goes by in twenty minutes and a game begins in late April. Cold does
 * not follow latitude alone: Norway and Alaska's south coast stay open all
 * winter, Hudson Bay, the Baltic, the Volga and the Amur freeze. So each spot
 * of the Earth has one number that never changes, its frost: how deep the
 * winter must be for water to freeze there. The season is then a few numbers
 * to compare it with, moved by a small step every 25 seconds, since the
 * routes of ships and the ways of armies depend on it.
 *
 * Everything is a pure function of the tick and of the map's size: nothing to
 * save, nothing to send.
 */

/** Ticks of a year (twenty minutes). */
export const YEAR_TICKS = 12_000;
/** The tick of the year a game begins at: late April (0.31 of a year). */
export const YEAR_START_TICK = 3_720;
/** Ticks between two steps of the ice and of the snow. */
export const SEASON_STEP = 250;
const STEPS = YEAR_TICKS / SEASON_STEP;

/** The tick of the year, 0 on the first of January, at this tick of a game.
 *  `shift` is the test panel's: how far it moved the calendar. */
export function yearTickAt(ticks: number, shift = 0): number {
  const t = (YEAR_START_TICK + ticks + shift) % YEAR_TICKS;
  return t < 0 ? t + YEAR_TICKS : t;
}

/** The year at this tick: 0 in January, 1 at its end. */
export function yearAt(ticks: number, shift = 0): number {
  return yearTickAt(ticks, shift) / YEAR_TICKS;
}

/** 0 in the middle of the summer of that half of the Earth, 1 in the middle of
 *  its winter. */
export function winterAt(year: number, north: boolean): number {
  const w = 0.5 + 0.5 * cosTurn(year);
  return north ? w : 1 - w;
}

// ---------------------------------------------------------------------------
// The frost of every spot
// ---------------------------------------------------------------------------

/** A frost no winter of ours reaches: no ice there, nor snow. */
export const NO_FROST = 255;
/** The frost of what freezes in the very middle of the winter only. */
const FROST_SCALE = 180;
/** Water at this latitude never thaws, at that one it never freezes, wherever
 *  the climate is the one of its latitude. */
const ALWAYS_ICE = 79;
const NEVER_ICE = 61;
/** Snow comes before the ice and goes after it: lying at the winter
 *  SNOW_SHARE * frost - SNOW_EARLY. */
const SNOW_EARLY = 0.05;
const SNOW_SHARE = 0.9;

/**
 * Where the climate is not the one of its latitude: longitude, latitude, how
 * far that reaches and how many degrees nearer the pole it feels there (both
 * in degrees of latitude). Where several reach, their mean counts.
 *
 * Set from how long each water really stays frozen: eight months for Hudson
 * Bay, six for the lower Amur, four for the Gulf of Finland, two for the sea
 * of Azov, never for Norway, Murmansk, Iceland and the south of Alaska.
 */
const CLIMATES: readonly (readonly [number, number, number, number])[] = [
  // The Gulf Stream: Norway, Barents, Svalbard's west, Iceland, the Isles.
  [5, 64, 7, -8],
  [13, 68, 5, -11],
  [28, 72, 6, -13],
  [34, 69.5, 3, -9.5],
  [8, 77, 5, -13],
  [-19, 64, 7, -8],
  [9, 61, 2, 2],
  [-3, 55, 6, 0],
  // Greenland: its ice sheet, its east coast, Nuuk kept open by the current.
  [-41, 73, 7, 8],
  [-36, 66, 4, 5],
  [-52, 63.5, 4, -6],
  [-64, 72, 6, 2.5],
  // Denmark, the Baltic, its gulfs, the White Sea.
  [10, 56, 4, 0],
  [18, 56, 2.5, 2],
  [18, 61, 2, 2.5],
  [22, 65, 3, 7],
  [27, 60, 3, 6.5],
  [23.5, 57.5, 2, 6.5],
  [38, 65, 4, 4],
  // Poland, Ukraine, the sea of Azov, the Volga, the north of the Caspian.
  [21, 52, 4, 8],
  [31, 50, 4, 13.5],
  [30.5, 46.6, 2, 16],
  [36.5, 46.4, 2.5, 17],
  [45, 56, 7, 10],
  [46, 49, 4, 15.5],
  [50.5, 46, 3, 18.5],
  // Kazakhstan, Siberia, Mongolia.
  [70, 47, 7, 17],
  [60, 50, 5, 15],
  [66, 57, 6, 11],
  [70, 65, 6, 6],
  [98, 65, 9, 7],
  [94, 50, 5, 15],
  [84, 55, 8, 13.5],
  [107, 53, 7, 13],
  [105, 47, 6, 16],
  [130, 62, 9, 9],
  [170, 66, 7, 5],
  // Manchuria, the Amur, Okhotsk, Sakhalin, Hokkaido's north, Kamchatka.
  [117, 48, 5, 17],
  [126, 46, 4, 19],
  [136, 50, 6, 18],
  [132, 43, 2.5, 19],
  [150, 59, 6, 12],
  [143, 50, 5, 15],
  [142, 45.5, 2, 16],
  [141.5, 43, 1.5, 17],
  [153, 46, 4, 8],
  [161, 54, 4, 5],
  [-172, 63, 6, 6],
  // Alaska: the Yukon, and the warm south coast down to Oregon.
  [-155, 64, 6, 7],
  [-150, 58, 6, -2],
  [-133, 55, 4, 0],
  [-125, 48, 5, 3],
  // Canada: the Prairies, Hudson Bay, Labrador, the Saint Lawrence.
  [-118, 63, 7, 9],
  [-105, 53, 8, 14],
  [-85, 59, 9, 14.5],
  [-77, 53, 5, 15],
  [-60, 56, 6, 12.5],
  [-70, 48, 4, 17],
  [-61, 48, 3, 15.5],
  [-53, 46, 3, 8],
  // The Great Lakes, the upper Mississippi, New England.
  [-87, 47.5, 4, 16],
  [-79, 45.5, 3, 17],
  [-81, 42, 3, 20],
  [-93, 43, 4, 19],
  [-73, 42, 3, 18],
];

/** Tiles of a cell of the climate, along each side: a tile of the half-size
 *  map that ships find their routes on. */
export const CLIMATE_CELL = 2;
/** Cells between two points where the climate is worked out in full. */
const GRID = 8;
/** The edges of the ice and of the snow wander by this many degrees... */
const BENDS = 0.7;
/** ...and are ragged by that many. */
const RAGGED = 0.45;

export interface Climate {
  /** Cells across and down. */
  readonly width: number;
  readonly height: number;
  /** The frost of each cell, row by row. */
  readonly frost: Uint8Array;
  /** Rows of cells north of the equator. */
  readonly equator: number;
}

const climates = new Map<number, Climate>();

/** The climate of the Earth on a map of that size. */
export function climateOf(map: { width(): number; height(): number }): Climate {
  const w = map.width();
  const h = map.height();
  const key = w * 65_536 + h;
  let climate = climates.get(key);
  if (climate === undefined) {
    climate = makeClimate(w, h);
    climates.set(key, climate);
  }
  return climate;
}

function makeClimate(mapW: number, mapH: number): Climate {
  const width = Math.ceil(mapW / CLIMATE_CELL);
  const height = Math.ceil(mapH / CLIMATE_CELL);
  const frost = new Uint8Array(width * height).fill(NO_FROST);
  // The Earth map's own projection (WorldEvents.lonLatToTile).
  const lonOf = (cx: number) =>
    ((cx * CLIMATE_CELL * 1030) / mapW + 44) / 2.86 - 180;
  const latOf = (cy: number) => (266 - (cy * CLIMATE_CELL * 515) / mapH) / 2.99;
  const equator = Math.round((266 * mapH) / 515 / CLIMATE_CELL);

  const gw = Math.floor(width / GRID) + 2;
  let above = new Float64Array(gw);
  let below = new Float64Array(gw);
  const felt = (gy: number, out: Float64Array) => {
    const lat = latOf(gy * GRID);
    for (let gx = 0; gx < gw; gx++) {
      let feels = lat < 0 ? -lat : lat;
      if (lat > 20) {
        const lon = lonOf(gx * GRID);
        let sum = 0;
        let weight = 0;
        for (const [lon0, lat0, reach, shift] of CLIMATES) {
          const dy = (lat - lat0) / reach;
          if (dy > 2.5 || dy < -2.5) continue;
          let dLon = lon - lon0;
          if (dLon > 180) dLon -= 360;
          else if (dLon < -180) dLon += 360;
          const dx = (dLon * cosTurn(lat0 / 360)) / reach;
          const d2 = dx * dx + dy * dy;
          if (d2 >= 6.25) continue;
          const w = exp(-d2);
          sum += shift * w;
          weight += w;
        }
        feels += sum / Math.max(1, weight);
      }
      out[gx] = feels + BENDS * noise(gx, gy);
    }
  };

  const perDegree = FROST_SCALE / (ALWAYS_ICE - NEVER_ICE);
  // Beyond this no snow lies, however ragged its edge.
  const mildest = ALWAYS_ICE - (254 + 1) / perDegree - RAGGED;
  for (let gy = 0; gy * GRID < height; gy++) {
    if (gy === 0) felt(0, above);
    else [above, below] = [below, above];
    felt(gy + 1, below);
    let coldest = 0;
    for (let gx = 0; gx < gw; gx++) {
      coldest = Math.max(coldest, above[gx], below[gx]);
    }
    if (coldest < mildest) continue;
    for (let k = 0; k < GRID && gy * GRID + k < height; k++) {
      const cy = gy * GRID + k;
      const ky = (k + 0.5) / GRID;
      const row = cy * width;
      for (let gx = 0; gx * GRID < width; gx++) {
        const left = above[gx] + (below[gx] - above[gx]) * ky;
        const right = above[gx + 1] + (below[gx + 1] - above[gx + 1]) * ky;
        if (left < mildest && right < mildest) continue;
        const x0 = gx * GRID;
        const x1 = Math.min(width, x0 + GRID);
        for (let cx = x0; cx < x1; cx++) {
          const feels =
            left +
            ((right - left) * (cx - x0 + 0.5)) / GRID +
            RAGGED * noise((cx >> 1) + 9_973, (cy >> 1) + 7_919);
          const f = Math.round((ALWAYS_ICE - feels) * perDegree);
          frost[row + cx] = f <= 0 ? 0 : f > 254 ? NO_FROST : f;
        }
      }
    }
  }
  return { width, height, frost, equator };
}

/** A bump of -1..1 for each spot, the same on every machine. */
function noise(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h & 0xffff) / 32_767.5 - 1;
}

/** The cell of the climate `tile` lies in. */
export function climateCell(
  climate: Climate,
  map: { x(ref: TileRef): number; y(ref: TileRef): number },
  tile: TileRef,
): number {
  return (map.y(tile) >> 1) * climate.width + (map.x(tile) >> 1);
}

// ---------------------------------------------------------------------------
// The season
// ---------------------------------------------------------------------------

/** One number for the north of the equator, one for its south. */
export type ByHalf = readonly [north: number, south: number];

/**
 * A step of the year. Each of its levels is compared with the frost of a
 * place: what lies there is what its level reaches (frost <= level).
 */
export interface Season {
  /** Which step of the year, from January on. */
  readonly step: number;
  /** The year in the middle of the step (yearAt). */
  readonly year: number;
  /** Water of that frost is ice. */
  readonly ice: ByHalf;
  /** Land of that frost lies under snow. */
  readonly snow: ByHalf;
  /** Land of that frost, and that no snow covers, is mud: the snow went less
   *  than a month ago, or comes within a month. */
  readonly mud: ByHalf;
}

/** Ticks the ground stays soft before the snow and after it: a month. */
export const MUD_TICKS = 1_000;

const iceLevel = (winter: number) => Math.floor(winter * FROST_SCALE);
const snowLevel = (winter: number) =>
  Math.floor(((winter + SNOW_EARLY) / SNOW_SHARE) * FROST_SCALE);

/** Land of that frost is under snow all year round: the ice caps. */
export const ALWAYS_SNOW = snowLevel(0);

const SEASONS: readonly Season[] = Array.from({ length: STEPS }, (_, step) => {
  const year = (step + 0.5) / STEPS;
  const half = (north: boolean) => {
    const at = (ticks: number) => winterAt(year + ticks / YEAR_TICKS, north);
    return {
      ice: iceLevel(at(0)),
      snow: snowLevel(at(0)),
      mud: snowLevel(Math.max(at(-MUD_TICKS), at(0), at(MUD_TICKS))),
    };
  };
  const n = half(true);
  const s = half(false);
  return {
    step,
    year,
    ice: [n.ice, s.ice],
    snow: [n.snow, s.snow],
    mud: [n.mud, s.mud],
  };
});

/**
 * The spring a game begins in: the north has thawed already, so that nobody
 * takes their first steps in the snow or in the mud. The ice is there.
 */
const FIRST_SPRING: readonly Season[] = SEASONS.map((s) => ({
  ...s,
  snow: [ALWAYS_SNOW, s.snow[1]],
  mud: [ALWAYS_SNOW, s.mud[1]],
}));

/** The season at this tick of a game. */
export function seasonAt(ticks: number, shift = 0): Season {
  const first =
    ticks + shift >= 0 && ticks + shift < YEAR_TICKS / 2 - YEAR_START_TICK;
  const step = Math.floor(yearTickAt(ticks, shift) / SEASON_STEP);
  return (first ? FIRST_SPRING : SEASONS)[step];
}

/** What the season makes of a piece of land, or of the ice over water. */
export enum Ground {
  Firm,
  Mud,
  Snow,
  /** Snow that never melts. */
  Polar,
}

export function groundAt(map: GameMap, tile: TileRef, season: Season): Ground {
  if (!map.isLand(tile)) {
    return isIce(map, tile, season) ? Ground.Snow : Ground.Firm;
  }
  const climate = climateOf(map);
  const frost = climate.frost[climateCell(climate, map, tile)];
  if (frost === NO_FROST) return Ground.Firm;
  const half = map.y(tile) >> 1 < climate.equator ? 0 : 1;
  if (frost <= ALWAYS_SNOW) return Ground.Polar;
  if (frost <= season.snow[half]) return Ground.Snow;
  return frost <= season.mud[half] ? Ground.Mud : Ground.Firm;
}

/** Whether the water at `tile` is ice: no ship goes there, an army may. */
export function isIce(map: GameMap, tile: TileRef, season: Season): boolean {
  if (!map.isWater(tile)) return false;
  const climate = climateOf(map);
  const half = map.y(tile) >> 1 < climate.equator ? 0 : 1;
  return climate.frost[climateCell(climate, map, tile)] <= season.ice[half];
}

/**
 * Ticks until the season makes something else of `tile` (melts its snow,
 * freezes its water...), null when nothing ever changes there.
 */
export function ticksUntilChange(
  map: GameMap,
  tile: TileRef,
  ticks: number,
  shift = 0,
): number | null {
  const now = groundAt(map, tile, seasonAt(ticks, shift));
  const toStep = SEASON_STEP - (yearTickAt(ticks, shift) % SEASON_STEP);
  for (let k = 0; k <= STEPS; k++) {
    const left = toStep + k * SEASON_STEP;
    if (groundAt(map, tile, seasonAt(ticks + left, shift)) !== now) return left;
  }
  return null;
}
