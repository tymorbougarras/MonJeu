/** SovNation: the grid that everything the seasons do follows (Seasons.ts). */

/** Tiles of a cell of the climate, along each side: a tile of the half-size
 *  map that ships find their routes on. */
export const CLIMATE_CELL = 2;

/** A bump of -1..1 for each spot, the same on every machine. */
export function noise(x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h & 0xffff) / 32_767.5 - 1;
}

/**
 * Where a place of the Earth is on its map (World 4000), from 0 to 1 across
 * and down. The map is a plate carrée cut west of the antimeridian; measured
 * on fifteen capes, right to about a third of a degree.
 */
export function earthX(lon: number): number {
  return (lon + 180) / 360 - 0.0328;
}
export function earthY(lat: number): number {
  return 0.5126 - lat * 0.00568;
}

/** And back, in degrees. */
export function lonOfEarthX(x: number): number {
  return (x + 0.0328) * 360 - 180;
}
export function latOfEarthY(y: number): number {
  return (0.5126 - y) / 0.00568;
}
