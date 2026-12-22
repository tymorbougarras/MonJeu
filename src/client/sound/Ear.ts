import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { TransformHandler } from "../TransformHandler";
import type { GameView } from "../view";

/** Where a sound falls for whoever leans over the map. */
export interface Heard {
  /** 0–1. */
  gain: number;
  /** -1 left … 1 right. */
  pan: number;
}

/** Below this a sound isn't worth a voice. */
const FAINT = 0.06;
/** What the edge of the screen leaves of the middle's loudness. */
const EDGE = 0.75;
/** Never all the way to one ear: this is a table, not a headset demo. */
const WIDEST = 0.65;
/** Zoom (pixels a tile) from which the ground is as near as it gets, and the
 *  level left when the whole Earth is in view. */
const NEAR_SCALE = 2.2;
const FAR_SCALE = 0.2;
const FAR_LEVEL = 0.5;

/** How far `zoom` has gone from one zoom to another, 0–1, as the eye judges
 *  it: each doubling counts the same. */
export function span(zoom: number, from: number, to: number): number {
  const t = Math.log2(zoom / from) / Math.log2(to / from);
  return Math.max(0, Math.min(1, t));
}

/**
 * The player's ear: over the middle of the screen, as high as the zoom. What
 * happens in view is heard, on its side; what happens off the map's edge
 * fades with the distance.
 */
export class Ear {
  constructor(
    private readonly transform: TransformHandler,
    private readonly game: GameView,
  ) {}

  /** Pixels a tile: how near the ground is. */
  scale(): number {
    return this.transform.scale;
  }

  /** Level left by the height alone. */
  height(): number {
    return (
      FAR_LEVEL + (1 - FAR_LEVEL) * span(this.scale(), FAR_SCALE, NEAR_SCALE)
    );
  }

  /** The map in view, in tiles. */
  view(): { left: number; top: number; right: number; bottom: number } {
    const [from, to] = this.transform.screenBoundingRect();
    return { left: from.x, top: from.y, right: to.x, bottom: to.y };
  }

  /** Null when it is too far to be heard. `least`: a level it keeps anyway,
   *  for what the player must not miss. */
  at(tile: TileRef, least = 0): Heard | null {
    return this.atPoint(this.game.x(tile), this.game.y(tile), least);
  }

  atPoint(x: number, y: number, least = 0): Heard | null {
    const { left, top, right, bottom } = this.view();
    const u = ((x - left) / Math.max(1, right - left)) * 2 - 1;
    const v = ((y - top) / Math.max(1, bottom - top)) * 2 - 1;
    // 0 in the middle, 1 on the edge of the screen, 2 a half-screen past it.
    const off = Math.max(Math.abs(u), Math.abs(v));
    const near =
      off <= 1 ? 1 - (1 - EDGE) * off * off : EDGE / (1 + (off - 1) * 2) ** 2;
    const gain = Math.max(least, near * this.height());
    if (gain < FAINT) return null;
    return { gain, pan: Math.max(-1, Math.min(1, u)) * WIDEST };
  }
}
