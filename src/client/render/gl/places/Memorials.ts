/**
 * Memorials — the stone that stays where a named battle was fought
 * (src/client/story): a low grey slab with a wreath on its face, no larger
 * than a house. It belongs to nobody and claims no ground: a town that grows
 * there grows around it, a building simply hides it. Only seen from close by.
 */

import type { MemorialVisual } from "../../types";
import type { Grounds } from "./Landmarks";
import { PLAIN_STYLE } from "./Paints";
import { PX, picture } from "./PlaceAtlas";
import { type Bundle, bundleOf, State } from "./Plan";

/** Shown from this zoom on: a view of a country has better to show. */
export const MEMORIAL_LEAST = 2;

/** What it needs of the map (PlaceMap). */
export interface Field extends Pick<Grounds, "put"> {
  clear(bundle: Bundle, gone: number): void;
}

export class Memorials {
  private readonly standing = new Map<string, Bundle>();

  constructor(
    private readonly at: Field,
    private readonly now: () => number,
    private readonly longAgo: number,
  ) {}

  /** All of them, each time: what is no longer there goes. */
  update(stones: readonly MemorialVisual[]): void {
    const left = new Set(this.standing.keys());
    for (const stone of stones) {
      const key = `${stone.x},${stone.y}`;
      if (left.delete(key) || this.standing.has(key)) continue;
      this.standing.set(key, this.raise(stone));
    }
    for (const key of left) {
      this.at.clear(this.standing.get(key)!, this.now());
      this.standing.delete(key);
    }
  }

  private raise({ x, y, fresh }: MemorialVisual): Bundle {
    const p = picture("battlestone");
    const b = bundleOf(-100);
    b.things.push({
      picture: p,
      x: Math.round((x + 0.5) * PX),
      y: Math.round((y + 0.5) * PX + p.plot[1] / 2),
      seed: (x * 7 + y * 13) % 256,
      style: PLAIN_STYLE,
      least: MEMORIAL_LEAST,
      afloat: 0,
      state: State.Well,
      born: 0,
      gone: 0,
      wild: true,
    });
    this.at.put(b, fresh ? this.now() : this.longAgo);
    return b;
  }
}
