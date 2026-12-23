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
import type { Hang } from "../places/Pins";
import { STAGE_LEVELS, stageOf } from "../places/Stages";
import type { RenderSettings } from "../RenderSettings";
import pinSrc from "../shaders/structure/pin.glsl?raw";
import shapesSrc from "../shaders/structure/shapes.glsl?raw";
import tokenSrc from "../shaders/structure/token.glsl?raw";
import { displayDpr } from "../utils/Dpr";
import { uniformsOf } from "../utils/GlUtils";
import { figuresSource } from "./PinFigures";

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

/** How far the point of a pin comes out of its head, in widths of the head. */
export const PIN_POINT = 0.24;

/** Puts token.glsl in the place its shader keeps for it. */
export function withToken(source: string): string {
  const known = Object.entries({
    STAGE_2: `${STAGE_LEVELS[1]}.0`,
    STAGE_3: `${STAGE_LEVELS[2]}.0`,
    PIN_POINT,
  }).map(([name, value]) => `#define ${name} ${value}\n`);
  return source.replace("//#token", known.join("") + tokenSrc);
}

/** Puts shapes.glsl, the silhouette and the light of each kind, in its place,
 *  and pin.glsl, which draws a pin. */
export function withShapes(source: string): string {
  return source
    .replace("//#shapes", shapesSrc)
    .replace("//#pin", pinSrc)
    .replace("//#figures", figuresSource());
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
    gl.uniform1f(at("uPinMine"), ss.pinMine);
    gl.uniform1f(at("uQuiet"), ss.quiet);
    gl.uniform1fv(at("uTokenScales"), scales);
    gl.uniform1f(at("uLocalPlayerID"), mine);
    gl.uniform1f(at("uHoverOwner"), hovered);
    gl.uniform1f(at("uEvery"), every || !ss.crowdControl ? 1 : 0);
  };
}

const smoothstep = (from: number, to: number, at: number): number => {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** One building, as the token of it is drawn. */
export interface TokenOf {
  column: number;
  /** Plus how new it is, 0 to just under 1 (token.glsl). */
  level: number;
  owner: number;
  /** Tiles to the nearest that matters more (TokenRoom.ts). */
  room: number;
  hang: Readonly<Hang>;
}

/**
 * token.glsl's sums, for whoever asks what is under the pointer: how wide the
 * token is, in CSS pixels, how far from the building's tile its middle lies,
 * in tiles, and whether it is there at all. `zoom` is in CSS pixels a tile.
 */
export function tokenBox(
  ss: RenderSettings["structure"],
  { zoom, mine, hovered, every }: TokenView,
  { column: col, level, owner, room, hang }: TokenOf,
): { size: number; across: number; down: number; shown: boolean } {
  const type = STRUCTURE_ORDER[col];
  const scale = (ss.shapes[type] ?? ss.shapes.Resource).scale;
  const [from, to] = ss.crowdControl
    ? [ss.pinFromZoom, ss.pinAtZoom]
    : [-2, -1];
  const fresh = level % 1;
  const sooner = owner === mine ? ss.pinMine : 1;
  const pinned = Math.max(
    smoothstep(from, to, zoom / sooner),
    smoothstep(0, 0.25, fresh),
  );
  const more = Math.max(Math.floor(level) - 1, 0);
  const grown =
    (1 + (col === 0 ? 0.3 : 0.15) * (1 - 1 / (1 + more * 0.22))) *
    (1 + 0.5 * fresh);
  const pin =
    ss.pinScale * mix(1, scale, 0.6) * (1 + 0.3 * smoothstep(8, 16, zoom));
  const pip = ss.pipScale * scale * (0.75 + 0.25 * stageOf(level));
  const size = ss.iconSize * grown * mix(pip, pin, pinned);
  const way = hang.y < 0 ? -1 : 1;
  const across = pinned * hang.x;
  const down = pinned * (hang.y + (way * size * (0.5 + PIN_POINT)) / zoom);
  const all = every || !ss.crowdControl;
  const watched = owner === mine || (hovered > 0 && owner === hovered);
  if (all || fresh > 0) return { size, across, down, shown: true };
  if (zoom < ss.worldZoom && !watched && mine !== 0) {
    return { size, across, down, shown: false };
  }
  const quiet = watched ? 1 : mix(ss.quiet, 3, smoothstep(1.2, 4, zoom));
  // Half there is there.
  return { size, across, down, shown: room * zoom >= size + quiet };
}
