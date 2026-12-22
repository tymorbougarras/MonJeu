/**
 * The seasons of a game: a year goes by in twenty minutes, from spring on.
 * Snow, ice and autumn leaves follow it (terrain.frag.glsl); no rule does.
 */

import seasonSrc from "../shaders/shared/season.glsl?raw";

/** Seconds of the game to a year. */
export const YEAR = 1200;
/** When a game begins: late April. */
const FROM = 0.31;

/** The year at this second of the game: 0 in January, 1 at its end. */
export function seasonAt(gameSeconds: number): number {
  return (FROM + gameSeconds / YEAR) % 1;
}

/** What the shaders need to know of it (season.glsl). */
export interface Seasons {
  /** seasonAt() */
  year: number;
  /** Only the Earth has seasons. */
  earth: boolean;
  /** The map's height, tiles. */
  rows: number;
}

/** What a map without any gets. */
export const NO_SEASONS: Seasons = { year: 0.4, earth: false, rows: 1 };

/** A shader with season.glsl where it says so. */
export function withSeasons(source: string): string {
  return source.replace("#include_season", seasonSrc);
}

export function setSeasons(
  gl: WebGL2RenderingContext,
  uniform: (name: string) => WebGLUniformLocation | null,
  { year, earth, rows }: Seasons,
): void {
  gl.uniform1f(uniform("uSeason"), year);
  gl.uniform1f(uniform("uPolar"), earth ? 1 : 0);
  gl.uniform1f(uniform("uRows"), rows);
}
