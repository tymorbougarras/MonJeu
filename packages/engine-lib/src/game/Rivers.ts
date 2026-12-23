import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { CLIMATE_CELL, earthX, earthY, noise } from "./ClimateCells";

/**
 * SovNation: where the great rivers run on the Earth map, and what their
 * floods cover. The map calls them seas like any other, and draws them one to
 * three tiles wide; here water is a river, or a lake, when nothing deep lies
 * near it. Its banks are the plains along it, in four ranks: a flood covers
 * the first, then the second, and so on.
 *
 * All of it is by cells of the climate (Seasons.ts), tiles of the half-size
 * map: what a drought empties and what a flood covers follow the same grid as
 * the ice.
 */

/** Ranks of a bank: how far a flood ever reaches, in cells. */
export const FLOOD_RANKS = 4;

/** The lands the rains of a monsoon flood every year. */
export enum Monsoon {
  None,
  /** India, Indochina, the south of China: from June to September. */
  Asia,
  /** The Amazon and those that join it: from March to June. */
  Amazon,
}

/** Boxes of longitudes and latitudes: west, east, south, north. */
const MONSOONS: readonly (readonly [
  Monsoon,
  number,
  number,
  number,
  number,
])[] = [
  [Monsoon.Asia, 67, 123, 8, 32.5],
  [Monsoon.Amazon, -79, -48, -13, 4],
];

/** Water this deep (GameMap.magnitude: some five tiles off any coast)... */
const DEEP = 3;
/** ...within this many cells is the sea's, not a river's. */
const NEAR_SEA = 5;
/** Land from there up is a hill: no flood climbs it (TerrainType). */
const HILL = 10;

const LAND = 0x80;
const MAGNITUDE = 0x1f;

const WATER = 0x80;
const RANK = 0x07;
const ZONE_SHIFT = 4;

export class Rivers {
  readonly width: number;
  readonly height: number;
  /** Per cell: WATER for a river's own; for a bank its rank, and the monsoon
   *  that floods it above. A cell can be both. */
  private readonly cells: Uint8Array;
  private readonly zones: readonly Zone[];
  private readonly mapWidth: number;

  constructor(map: GameMap) {
    const w = map.width();
    this.mapWidth = w;
    this.width = Math.floor(w / CLIMATE_CELL);
    this.height = Math.floor(map.height() / CLIMATE_CELL);
    this.cells = new Uint8Array(this.width * this.height);
    this.zones = monsoonZones(map, this.width, this.height);
    // Direct terrain access, same precedent as ConnectedComponents.
    const { terrain } = map as unknown as { terrain?: Uint8Array };
    this.survey(
      terrain ??
        Uint8Array.from({ length: w * map.height() }, (_, tile) =>
          map.terrainByte(tile),
        ),
    );
    this.placeMonsoons();
  }

  cellOf(tile: TileRef): number {
    const w = this.mapWidth;
    const x = tile % w;
    return (((tile - x) / w) >> 1) * this.width + (x >> 1);
  }

  /** Whether the water of that cell is a river's, or a small lake's. */
  isRiver(cell: number): boolean {
    return (this.cells[cell] & WATER) !== 0;
  }

  /** How far from the river the land of that cell is, 1 to FLOOD_RANKS; 0
   *  where no flood ever comes. */
  rank(cell: number): number {
    return this.cells[cell] & RANK;
  }

  /** The monsoon that floods that bank. */
  monsoon(cell: number): Monsoon {
    return ((this.cells[cell] >> ZONE_SHIFT) & 0x03) as Monsoon;
  }

  /** The lands of a monsoon, away from the rivers too. */
  monsoonAt(tile: TileRef): Monsoon {
    const cell = this.cellOf(tile);
    const x = cell % this.width;
    const y = (cell - x) / this.width;
    for (const { zone, x0, x1, y0, y1 } of this.zones) {
      if (x >= x0 && x < x1 && y >= y0 && y < y1) return zone;
    }
    return Monsoon.None;
  }

  private survey(terrain: Uint8Array): void {
    const { cells, width, height } = this;
    const deep = new Uint8Array(cells.length);
    const plain = new Uint8Array(cells.length);
    const water = new Uint8Array(cells.length);
    for (let cy = 0; cy < height; cy++) {
      this.readRow(terrain, cy, deep, plain, water);
    }
    const sea = this.widenDown(this.widenAcross(deep));
    let front: number[] = [];
    const seen = new Uint8Array(cells.length);
    for (let cell = 0; cell < cells.length; cell++) {
      if (water[cell] === 0 || sea[cell] !== 0) continue;
      // The land in a cell that is half river is its first bank.
      cells[cell] = WATER | plain[cell];
      seen[cell] = 1;
      front.push(cell);
    }
    for (let d = 1; d <= FLOOD_RANKS; d++) {
      const next: number[] = [];
      const spread = (cell: number) => {
        if (seen[cell] !== 0 || plain[cell] === 0) return;
        seen[cell] = 1;
        next.push(cell);
        // The edge of the water is ragged.
        const x = cell % width;
        const y = (cell - x) / width;
        const far = d + (noise((x >> 1) + 313, (y >> 1) + 777) > 0.35 ? 1 : 0);
        if (far <= FLOOD_RANKS) cells[cell] = far;
      };
      for (const cell of front) {
        const x = cell % width;
        const up = cell >= width;
        const down = cell + width < cells.length;
        if (up) spread(cell - width);
        if (down) spread(cell + width);
        if (x > 0) spread(cell - 1);
        if (x < width - 1) spread(cell + 1);
        // One step in two goes round the corner: as wide in every direction.
        if (d % 2 === 1) continue;
        if (up && x > 0) spread(cell - width - 1);
        if (up && x < width - 1) spread(cell - width + 1);
        if (down && x > 0) spread(cell + width - 1);
        if (down && x < width - 1) spread(cell + width + 1);
      }
      front = next;
    }
  }

  /** What there is in each cell of a row: its method of its own, or V8 never
   *  settles on how to run the loop over the whole map. */
  private readRow(
    terrain: Uint8Array,
    cy: number,
    deep: Uint8Array,
    plain: Uint8Array,
    water: Uint8Array,
  ): void {
    const { width, mapWidth: w } = this;
    let cell = cy * width;
    let t = cy * 2 * w;
    for (let cx = 0; cx < width; cx++, cell++, t += 2) {
      let wet = 0;
      let low = 0;
      let sea = 0;
      for (let i = 0; i < 4; i++) {
        const byte = terrain[t + (i & 1) + (i >> 1) * w];
        if ((byte & LAND) === 0) {
          wet = 1;
          if ((byte & MAGNITUDE) >= DEEP) sea = 1;
        } else if ((byte & MAGNITUDE) < HILL) {
          low = 1;
        }
      }
      water[cell] = wet;
      deep[cell] = sea;
      // One tile of plain is enough: no army slips by at a hill's foot.
      plain[cell] = low;
    }
  }

  /** Every cell within NEAR_SEA of a marked one along its row. */
  private widenAcross(marks: Uint8Array): Uint8Array {
    const { width, height } = this;
    const out = new Uint8Array(marks.length);
    for (let y = 0; y < height; y++) widenRow(marks, out, y * width, width);
    return out;
  }

  /** ...along its column. Row by row all the same: the memory likes it. */
  private widenDown(marks: Uint8Array): Uint8Array {
    const { width, height } = this;
    const out = new Uint8Array(marks.length);
    /** Of each column, how many rows ago one was marked. */
    const since = new Uint16Array(width).fill(NEAR_SEA + 1);
    for (let y = 0; y < height; y++) spreadRow(marks, out, y * width, since);
    since.fill(NEAR_SEA + 1);
    for (let y = height - 1; y >= 0; y--) {
      spreadRow(marks, out, y * width, since);
    }
    return out;
  }

  private placeMonsoons(): void {
    for (const { zone, x0, x1, y0, y1 } of this.zones) {
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const cell = y * this.width + x;
          if ((this.cells[cell] & RANK) === 0) continue;
          this.cells[cell] |= zone << ZONE_SHIFT;
        }
      }
    }
  }
}

function widenRow(
  marks: Uint8Array,
  out: Uint8Array,
  start: number,
  length: number,
): void {
  const end = start + length;
  let left = 0;
  for (let i = start; i < end; i++) {
    if (marks[i] !== 0) left = NEAR_SEA + 1;
    if (left > 0) {
      out[i] = 1;
      left--;
    }
  }
  left = 0;
  for (let i = end - 1; i >= start; i--) {
    if (marks[i] !== 0) left = NEAR_SEA + 1;
    if (left > 0) {
      out[i] = 1;
      left--;
    }
  }
}

function spreadRow(
  marks: Uint8Array,
  out: Uint8Array,
  start: number,
  since: Uint16Array,
): void {
  for (let x = 0; x < since.length; x++) {
    const rows = marks[start + x] !== 0 ? 0 : since[x] + 1;
    since[x] = Math.min(rows, NEAR_SEA + 1);
    if (rows <= NEAR_SEA) out[start + x] = 1;
  }
}

/** A box of cells: x0 and y0 are in it, x1 and y1 are not. */
interface Zone {
  zone: Monsoon;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** The lands of the monsoons, in cells of a map of that size. */
function monsoonZones(map: GameMap, width: number, height: number): Zone[] {
  const x = (lon: number) => Math.floor(earthX(lon) * width);
  const y = (lat: number) => Math.floor(earthY(lat) * height);
  return MONSOONS.map(([zone, west, east, south, north]) => ({
    zone,
    x0: Math.max(0, x(west)),
    x1: Math.min(width, x(east)),
    y0: Math.max(0, y(north)),
    y1: Math.min(height, y(south)),
  }));
}

const all = new Map<number, Rivers>();
/** The last ones asked for: a game asks for the same thousands of times. */
let lastKey = -1;
let last: Rivers | undefined;

/**
 * The rivers of the Earth on a map of that size. Asked for first as the map
 * is loaded, before anything is blown away on it: craters are no rivers, and
 * a game resumed must know the same ones as the game that was saved.
 */
export function riversOf(map: GameMap): Rivers {
  const key = map.width() * 65_536 + map.height();
  if (key === lastKey) return last!;
  let rivers = all.get(key);
  if (rivers === undefined) {
    rivers = new Rivers(map);
    all.set(key, rivers);
  }
  lastKey = key;
  last = rivers;
  return rivers;
}
