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
import { displayDpr } from "../utils/Dpr";
import { uniformsOf } from "../utils/GlUtils";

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

/** Who is looking at the tokens, and how. */
export interface TokenView {
  /** Screen pixels a tile. */
  zoom: number;
  /** Small ids: the player's, and of whose land the cursor is on (0: none). */
  mine: number;
  hovered: number;
  /** Every building: one is being placed, or a kind picked out. */
  every: boolean;
}

/** Sends the uniforms of token.glsl to the program in use. */
export function tokenUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): (settings: RenderSettings["structure"], view: TokenView) => void {
  const at = uniformsOf(gl, program);
  const scales = new Float32Array(ATLAS_COLS);
  return (ss, { zoom, mine, hovered, every }) => {
    STRUCTURE_ORDER.forEach((type, i) => {
      scales[i] = (ss.shapes[type] ?? ss.shapes.Resource).scale;
    });
    gl.uniform1f(at("uZoom"), zoom);
    gl.uniform1f(at("uDpr"), displayDpr());
    gl.uniform1f(at("uIconSize"), ss.iconSize);
    gl.uniform1f(at("uPipScale"), ss.pipScale);
    gl.uniform1f(at("uPinScale"), ss.pinScale);
    if (ss.crowdControl) {
      gl.uniform2f(at("uPinZooms"), ss.pinFromZoom, ss.pinAtZoom);
    } else gl.uniform2f(at("uPinZooms"), -2, -1);
    gl.uniform1f(at("uQuiet"), ss.quiet);
    gl.uniform1fv(at("uTokenScales"), scales);
    gl.uniform1f(at("uLocalPlayerID"), mine);
    gl.uniform1f(at("uHoverOwner"), hovered);
    gl.uniform1f(at("uEvery"), every || !ss.crowdControl ? 1 : 0);
  };
}
