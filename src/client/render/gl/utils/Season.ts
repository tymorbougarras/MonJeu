/**
 * The seasons of a game, as the drawings need them. What time of the year it
 * is, what is ice and what lies under snow are the engine's to say
 * (engine-lib/game/Seasons.ts), since ships and armies obey it: here they are
 * only made to come and go smoothly (season.glsl).
 */

import {
  ALWAYS_SNOW,
  type ByHalf,
  climateOf,
  SEASON_STEP,
  seasonAt,
  yearAt,
  yearTickAt,
} from "@sovnation/engine-lib/game/Seasons";
import seasonSrc from "../shaders/shared/season.glsl?raw";
import { createTexture2D } from "./GlUtils";

/** What the shaders need to know of it (season.glsl). */
export interface Seasons {
  /** 0 in January, 1 at its end. */
  year: number;
  /** Only the Earth has seasons. */
  earth: boolean;
  /** The map's height, tiles. */
  rows: number;
  /** Land of that frost lies under snow, water of that frost is ice. */
  snow: ByHalf;
  ice: ByHalf;
  /** Land of that frost is under snow all year round; under 0: whatever lies
   *  beyond the polar circles. */
  forever: number;
  /** The frost of each place (frostTexture), or null without any. */
  frost: WebGLTexture | null;
}

/** A game without any: the ice caps, a day in late May. */
const STILL = {
  year: 0.4,
  snow: [ALWAYS_SNOW, ALWAYS_SNOW],
  ice: [-4, -4],
  forever: -1,
} as const;

/** What a map without any gets. */
export const NO_SEASONS: Seasons = {
  ...STILL,
  earth: false,
  rows: 1,
  frost: null,
};

/**
 * The season at this tick of a game, or null for a game without any. Snow and
 * ice are the engine's or a little more, never less: they are drawn before
 * they matter and go after, so that no ship is ever stopped by open water.
 */
export function seasonsAt(
  ticks: number | null,
  shift = 0,
): Pick<Seasons, "year" | "snow" | "ice" | "forever"> {
  if (ticks === null) return STILL;
  const now = seasonAt(ticks, shift);
  // Nothing comes before a game begins.
  const before = seasonAt(Math.max(0, ticks - SEASON_STEP), shift);
  const after = seasonAt(ticks + SEASON_STEP, shift);
  const along = (yearTickAt(ticks, shift) % SEASON_STEP) / SEASON_STEP;
  const eased = (what: "snow" | "ice"): ByHalf => {
    const of = (half: 0 | 1) => {
      const [a, b, c] = [
        before[what][half],
        now[what][half],
        after[what][half],
      ];
      return Math.max(a + (b - a) * along, b + (c - b) * along);
    };
    return [of(0), of(1)];
  };
  return {
    year: yearAt(ticks, shift),
    snow: eased("snow"),
    ice: eased("ice"),
    forever: ALWAYS_SNOW,
  };
}

/** How deep the winter must be for each place to freeze: R8, a texel to a
 *  cell of the climate (2 x 2 tiles). */
export function frostTexture(
  gl: WebGL2RenderingContext,
  mapW: number,
  mapH: number,
): WebGLTexture {
  const { width, height, frost } = climateOf({
    width: () => mapW,
    height: () => mapH,
  });
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  return createTexture2D(gl, {
    width,
    height,
    internalFormat: gl.R8,
    format: gl.RED,
    type: gl.UNSIGNED_BYTE,
    data: frost,
    filter: gl.NEAREST,
  });
}

/** A shader with season.glsl where it says so. */
export function withSeasons(source: string): string {
  return source.replace("#include_season", seasonSrc);
}

/** `unit`: a texture unit nothing else uses in that program; `spare`: any
 *  picture, for a map without frost. */
export function setSeasons(
  gl: WebGL2RenderingContext,
  uniform: (name: string) => WebGLUniformLocation | null,
  { year, earth, rows, snow, ice, forever, frost }: Seasons,
  unit: number,
  spare: WebGLTexture,
): void {
  gl.uniform1f(uniform("uSeason"), year);
  gl.uniform1f(uniform("uPolar"), earth && frost !== null ? 1 : 0);
  gl.uniform1f(uniform("uRows"), rows);
  gl.uniform2f(uniform("uSnow"), snow[0], snow[1]);
  gl.uniform2f(uniform("uIce"), ice[0], ice[1]);
  gl.uniform1f(uniform("uForever"), forever);
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, frost ?? spare);
  gl.uniform1i(uniform("uFrost"), unit);
}
