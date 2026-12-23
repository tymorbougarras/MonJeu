import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { OfIconName } from "../../components/OfIcon";
import type { NatureSeen } from "../../render/gl/nature/NatureAt";
import type { Sighting } from "../../render/gl/places/Beasts";
import type { Standing } from "../../render/gl/places/Plan";
import type { SeaSeen } from "../../render/gl/sea/SeaAt";
import type { SkyAt } from "../../render/gl/sky/Weather";
import type { Trace } from "../../render/gl/traces/WarScars";
import { translateText } from "../../Utils";
import type { GameView, PlayerView } from "../../view";
import type { Forecasts } from "./Attack";
import type { HereLog } from "./HereLog";

/**
 * The corner card says what is under the cursor. It asks its sources, one
 * small file per kind of thing (Here.ts has their order): each looks at one
 * point of the map and answers with a Sheet, or null. They only read what the
 * game and the drawing already know. A sentence nobody is sure of is not
 * written: a source that lacks a fact leaves its line out.
 */

/** What the map draws, as MapRenderer tells it; not there in every screen. */
export interface HereView {
  buildingAt(x: number, y: number): number | null;
  standingAt(x: number, y: number): Standing | null;
  beastAt(x: number, y: number, within: number): Sighting | null;
  skyAt(x: number, y: number): SkyAt | null;
  traceAt(x: number, y: number): Trace | null;
  natureAt(x: number, y: number): NatureSeen | null;
  seaAt(x: number, y: number): SeaSeen | null;
  /** Where a unit that moves is drawn now: its middle, in tiles. A train is
   *  drawn on its rails, some way from the tile the game has it on. */
  drawnAt(unitID: number): { x: number; y: number } | null;
}

/** One look at a point of the map. */
export interface Look {
  game: GameView;
  me: PlayerView | null;
  /** Tiles, and parts of them. */
  x: number;
  y: number;
  tile: TileRef;
  /** CSS pixels a tile. */
  scale: number;
  view: HereView | null;
  /** What was noted since the game began. */
  log: HereLog | null;
  /** What an attack would cost, asked of the engine. */
  forecasts: Forecasts | null;
  /** The sheet shown until now: the same thing is kept rather than its
   *  neighbour, so that two ships side by side do not make it flicker. */
  before: string | null;
  /** The card has a corner of its own: my land is told by what is on it. */
  wide: boolean;
}

export type Tone = "good" | "bad" | "warn" | "gold" | "quiet";

export interface Line {
  icon: OfIconName;
  text: string;
  tone?: Tone;
  /** A country it speaks of, named after the text with its colour. */
  who?: PlayerView | null;
  /** Seconds until it is no longer so. */
  left?: number | null;
}

/** What the card says of one thing. */
export interface Sheet {
  /** The same thing has the same key. */
  key: string;
  icon: OfIconName;
  title: string;
  /** What it is, beside a title that is its name; its level. */
  kind?: string;
  owner: PlayerView | null;
  /** Where it is, after its owner: "près de Lyon". */
  where?: string | null;
  /** Its hull; the share is null where nobody knows how much is whole. */
  meter?: { share: number | null; label: string };
  /** Said at once. */
  lines: Line[];
  /** Said once the cursor rests. */
  more: Line[];
}

export type Source = (look: Look) => Sheet | null;

/** The replay viewer's game knows its units and its countries, and no more. */
export const isReplay = (game: GameView): boolean =>
  (game as Partial<GameView>).nearbyUnits === undefined;

/** Most lines at once. */
export const MOST_LINES = 4;

export const say = (
  key: string,
  params: Record<string, string | number> = {},
): string => translateText(`here.${key}`, params);

/** A line of the card, its text under `here.` in the language files. */
export function line(
  icon: OfIconName,
  key: string,
  params: Record<string, string | number> = {},
  rest: Omit<Line, "icon" | "text"> = {},
): Line {
  return { icon, text: say(key, params), ...rest };
}

/** How far a tile is from the point looked at, in tiles. */
export function farFrom({ game, x, y }: Look, tile: TileRef): number {
  return Math.hypot(game.x(tile) + 0.5 - x, game.y(tile) + 0.5 - y);
}

export type Side = "you" | "ally" | "other";

export function sideOf(me: PlayerView | null, owner: PlayerView): Side {
  if (owner === me) return "you";
  return me !== null && me.isFriendly(owner) ? "ally" : "other";
}

/** Whether I may know what its owner alone does: mine, or a friend's. */
export const isOurs = (me: PlayerView | null, owner: PlayerView): boolean =>
  sideOf(me, owner) !== "other";
