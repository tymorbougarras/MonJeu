/**
 * SovNation living army: how dark soldiers make the land they stand on. One
 * scale for every country and all the time: as dark means as many soldiers.
 *
 * SHADE_FROM soldiers a tile leave the country's own colour; every doubling
 * from there is one DOUBLING darker, up to SHADE_DOUBLINGS of them.
 */

/** Soldiers a tile that begin to show. */
export const SHADE_FROM = 10;
/** Doublings from there to the darkest: 2,560 a tile. */
export const SHADE_DOUBLINGS = 8;
/** Steps the shade is told in, for one doubling. */
const STEPS = 8;
/** What a shade is told as: 0 (none) to 255 (the darkest). */
const TOLD = 4;
/**
 * A border cell is read with the eight around it, against half their land:
 * what a country has on its side of a straight border.
 */
export const SHADE_WINDOW_TILES = 288;

/** How dark (0..255) so many soldiers a tile are. */
export function shadeOf(perTile: number): number {
  let x = perTile / SHADE_FROM;
  if (!(x > 1)) return 0;
  let doublings = 0;
  while (x >= 2 && doublings < SHADE_DOUBLINGS) {
    x /= 2;
    doublings++;
  }
  if (doublings === SHADE_DOUBLINGS) return 255;
  return Math.min(255, Math.round((doublings + x - 1) * STEPS) * TOLD);
}

/** The other way round: soldiers a tile that look that dark (0..255). */
export function soldiersOf(shade: number): number {
  if (shade <= 0) return 0;
  const doublings = Math.min(SHADE_DOUBLINGS, shade / (STEPS * TOLD));
  const whole = Math.floor(doublings);
  let x = SHADE_FROM * (1 + doublings - whole);
  for (let k = 0; k < whole; k++) x *= 2;
  return x;
}
