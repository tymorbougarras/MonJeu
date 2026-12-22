/**
 * Landmarks — the wonders of the world (engine-lib/game/Wonders.ts) on the
 * land: thirteen monuments that were there before anybody and that nothing
 * tears down. They hold their ground like a building of the game: houses,
 * works and the wild keep off it, streets and roads may run under it, and a
 * city founded on it has the wonder for its heart (Town.ts).
 */

import { WONDERS } from "@sovnation/engine-lib/game/Wonders";
import type { WonderVisual } from "../../types";
import { PLAIN_STYLE } from "./Paints";
import { PX, picture } from "./PlaceAtlas";
import { type Bundle, bundleOf, Held, State, type Thing } from "./Plan";

/** What it needs of the map (PlaceMap). */
export interface Grounds {
  /** Shows a bundle that was there from `born` on. */
  put(bundle: Bundle, born: number): void;
  /** Has a thing that changed sent again. */
  touch(thing: Thing): void;
}

/**
 * The middle of the south edge of its plot, from the middle of the tile that
 * decides who has it; tiles. The others stand right around that tile.
 */
const FEET: Partial<Record<string, readonly [number, number]>> = {
  // The mouth of its harbour meets the sea.
  carthage: [-3.5, 8],
};

export interface Foot {
  x: number;
  y: number;
}

/** Where the picture of a wonder stands, tiles. */
export function footOf({
  wonder,
  x,
  y,
}: Pick<WonderVisual, "wonder" | "x" | "y">): Foot {
  const { key } = WONDERS[wonder];
  const { plot } = picture(`wonder_${key}`);
  const [dx, dy] = FEET[key] ?? [0, plot[1] / PX / 2];
  return { x: x + 0.5 + dx, y: y + 0.5 + dy };
}

/** How far it rises over the south edge of its plot, tiles. */
export function heightOf(wonder: number): number {
  return picture(`wonder_${WONDERS[wonder].key}`).foot[1] / PX;
}

/** The corners of its garden are cut: houses may stand there. */
const CUT = 4;

export class Landmarks {
  private readonly standing = new Map<number, Thing>();

  constructor(
    private readonly at: Grounds,
    private readonly longAgo: number,
  ) {}

  /** Each wonder, with who has it. */
  update(wonders: readonly WonderVisual[]): void {
    for (const w of wonders) {
      const thing = this.standing.get(w.wonder);
      if (thing === undefined) this.found(w);
      else if (thing.afloat !== w.owner) {
        // It strikes one flag and hoists the other.
        thing.afloat = w.owner;
        this.at.touch(thing);
      }
    }
  }

  private found(w: WonderVisual): void {
    const p = picture(`wonder_${WONDERS[w.wonder].key}`);
    const foot = footOf(w);
    const [wide, deep] = p.plot;
    const x = Math.round(foot.x * PX);
    const y = Math.round(foot.y * PX);
    const b = bundleOf(-2 - w.wonder);
    const thing: Thing = {
      picture: p,
      x,
      y,
      seed: 0,
      style: PLAIN_STYLE,
      least: 0.1,
      afloat: w.owner,
      state: State.Well,
      born: 0,
      gone: 0,
      wild: true,
      behind: deep,
    };
    b.things.push(thing);
    b.claims.push({
      x: x - wide / 2 + CUT,
      y: y - deep + CUT,
      w: wide - 2 * CUT,
      h: deep - 2 * CUT,
      held: Held.Core,
      bundle: b,
      soft: true,
    });
    this.standing.set(w.wonder, thing);
    this.at.put(b, this.longAgo);
  }
}
