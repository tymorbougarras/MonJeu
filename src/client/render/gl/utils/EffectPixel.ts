/** A pixel of what is drawn on the map is at least this wide on screen, CSS
 *  pixels. */
const MIN_PIXEL = 1.6;

/** Side of one drawn pixel, tiles, `zoom` CSS pixels a tile: half a tile,
 *  doubled until it shows. */
export function effectPixel(zoom: number): number {
  let pixel = 0.5;
  while (pixel * zoom < MIN_PIXEL && pixel < 64) pixel *= 2;
  return pixel;
}
