/**
 * What the token of each kind of building has in common wherever it is drawn:
 * its column in the icon atlas, its size, and which lies over which. The
 * shapes are in structure.frag.glsl, the sizes on the screen in token.glsl.
 */

import {
  RESOURCE_SITE_TYPES,
  UT_AIRPORT,
  UT_CITY,
  UT_COASTAL_BATTERY,
  UT_DEFENSE_POST,
  UT_FACTORY,
  UT_FARM,
  UT_MISSILE_SILO,
  UT_PORT,
  UT_SAM_LAUNCHER,
} from "../../types";
import type { RenderSettings } from "../RenderSettings";
import tokenSrc from "../shaders/structure/token.glsl?raw";

/** Structure types in the order of the atlas columns. */
export const STRUCTURE_ORDER = [
  UT_CITY,
  UT_PORT,
  UT_FACTORY,
  UT_DEFENSE_POST,
  UT_SAM_LAUNCHER,
  UT_MISSILE_SILO,
  UT_AIRPORT,
  UT_FARM,
  UT_COASTAL_BATTERY,
  ...RESOURCE_SITE_TYPES,
] as const;

export const ATLAS_COLS = STRUCTURE_ORDER.length;

const column = (type: string) =>
  STRUCTURE_ORDER.indexOf(type as (typeof STRUCTURE_ORDER)[number]);

/** Columns from the least to the most important: the last lies on top. */
const BY_WEIGHT: readonly number[] = [
  UT_FARM,
  ...RESOURCE_SITE_TYPES,
  UT_DEFENSE_POST,
  UT_COASTAL_BATTERY,
  UT_FACTORY,
  UT_PORT,
  UT_SAM_LAUNCHER,
  UT_AIRPORT,
  UT_MISSILE_SILO,
  UT_CITY,
].map(column);

/** The place of each column in that order. */
export const WEIGHTS: readonly number[] = STRUCTURE_ORDER.map((_, col) =>
  BY_WEIGHT.indexOf(col),
);

/** Unit type to atlas column, for the types this game has. */
export function atlasColumns(unitTypes: readonly string[]) {
  return new Map(
    unitTypes.map((t) => [t, column(t)] as const).filter(([, c]) => c >= 0),
  );
}

/** Puts token.glsl in the place its shader keeps for it. */
export function withToken(source: string): string {
  return source.replace("//#token", tokenSrc);
}

/** Sends the uniforms of token.glsl to the program in use. */
export function tokenUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): (settings: RenderSettings["structure"], zoom: number) => void {
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uZoom = at("uZoom");
  const uIconSize = at("uIconSize");
  const uDotsThreshold = at("uDotsThreshold");
  const uDotScale = at("uDotScale");
  const uScaleFactor = at("uScaleFactor");
  const uPinScale = at("uPinScale");
  const uPinZooms = at("uPinZooms");
  const uTokenScales = at("uTokenScales");
  const scales = new Float32Array(ATLAS_COLS);
  return (ss, zoom) => {
    STRUCTURE_ORDER.forEach((type, i) => {
      scales[i] = (ss.shapes[type] ?? ss.shapes.Resource).scale;
    });
    gl.uniform1f(uZoom, zoom);
    gl.uniform1f(uIconSize, ss.iconSize);
    gl.uniform1f(uDotsThreshold, ss.dotsZoomThreshold);
    gl.uniform1f(uDotScale, ss.dotScale);
    gl.uniform1f(uScaleFactor, ss.iconScaleFactorZoomedOut);
    gl.uniform1f(uPinScale, ss.pinScale);
    gl.uniform2f(uPinZooms, ss.pinFromZoom, ss.pinAtZoom);
    gl.uniform1fv(uTokenScales, scales);
  };
}
