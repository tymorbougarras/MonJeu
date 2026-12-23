import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Cell } from "@sovnation/engine-api/game/GameTypes";
import type { TransformHandler } from "../TransformHandler";
import type { GameView } from "../view";

/** Where a sound falls for whoever leans over the map. */
export interface Heard {
  /** 0–1. */
  gain: number;
  /** -1 left … 1 right. */
  pan: number;
  /** 0–1, for what is out of view: how much the distance muffles it. */
  far?: number;
  /** It happens between others: the mixer keeps it behind all the rest. */
  others?: true;
}

/** What is heard, and how much of it there is to see. */
export interface Source {
  /** Tiles it covers on the map: a shell is a dot, a hydrogen bomb a country. */
  size?: number;
  /** A level it keeps for as long as it is in view, even from far above. */
  least?: number;
  /** Tiles from the edge of the screen at which it falls silent, on a map as
   *  wide as World 4000: only what shakes the world is heard from afar. */
  carries?: number;
  /** A level it keeps even out of view: only what answers an order. */
  always?: number;
  /** It happens between others, and touches nothing of the player's
   *  (TouchesMe.ts): a murmur close by, nothing at all from higher up,
   *  whatever the rest says. */
  others?: boolean;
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
/** A thing this small on screen, in pixels, can't be made out, so it can't be
 *  heard; from that big on it is plain. */
const UNSEEN = 3;
const PLAIN = 24;
/** From space even a hydrogen bomb is low thunder: its level, and how much
 *  the void muffles it. */
const SPACE_LEVEL = 0.6;
const SPACE_FAR = 0.35;
/**
 * What happens between others, against the same thing done to the player: its
 * level right above it, how muffled it is, and the zoom from which it can be
 * made out. A country the size of Tunisia fills the screen at 5: seen whole
 * with its neighbours, only its own noises are left.
 */
export const OTHERS_LEVEL = 0.2;
const OTHERS_FAR = 0.5;
const OTHERS_FROM = { from: 5, to: 12 };
/** Tiles covered by what doesn't say. */
const USUAL_SIZE = 6;
/** Width of World 4000, in tiles. */
const WORLD_WIDTH = 4120;

/** How far `zoom` has gone from one zoom to another, 0–1, as the eye judges
 *  it: each doubling counts the same. */
export function span(zoom: number, from: number, to: number): number {
  const t = Math.log2(zoom / from) / Math.log2(to / from);
  return Math.max(0, Math.min(1, t));
}

/**
 * The player's ear, over the middle of the screen and as high as the zoom:
 * what is seen is heard, on its side, when it touches the player. A war on the
 * other side of the Earth is silent, and so is a shell too small to be made
 * out. Other people's wars are a murmur, and only for whoever leans right over
 * them: that is what keeps forty countries at war from being a din.
 *
 * Only what shakes the world carries past the edge of the screen: a hydrogen
 * bomb is thunder two countries away, and nothing at all beyond an ocean.
 *
 * On the globe there is nothing else to hear: no ship and no town shows from
 * space, and what falls on the far side of the Earth is silent.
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

  /** Level left of what happens between others: 0 from high up. */
  others(): number {
    if (this.space() !== null) return 0;
    return OTHERS_LEVEL * span(this.scale(), OTHERS_FROM.from, OTHERS_FROM.to);
  }

  /** Level left by the height alone. */
  height(): number {
    return (
      FAR_LEVEL + (1 - FAR_LEVEL) * span(this.scale(), FAR_SCALE, NEAR_SCALE)
    );
  }

  /** How much of space is round the globe, 0–1; null on the flat map. */
  space(): number | null {
    return this.transform.globePose()?.space ?? null;
  }

  /** The map in view, in tiles. */
  view(): { left: number; top: number; right: number; bottom: number } {
    const [from, to] = this.transform.screenBoundingRect();
    return { left: from.x, top: from.y, right: to.x, bottom: to.y };
  }

  /** Null when there is nothing of it to see. */
  at(tile: TileRef, source?: Source): Heard | null {
    return this.atPoint(this.game.x(tile), this.game.y(tile), source);
  }

  atPoint(x: number, y: number, source: Source = {}): Heard | null {
    const globe = this.transform.globePose();
    if (source.others === true) {
      return globe === null ? this.murmur(x, y, source.size) : null;
    }
    if (globe !== null) return this.fromSpace(x, y, globe.flat.zoom, source);
    const { size = USUAL_SIZE, least = 0, carries = 0, always = 0 } = source;
    const { left, top, right, bottom } = this.view();
    const u = ((x - left) / Math.max(1, right - left)) * 2 - 1;
    const v = ((y - top) / Math.max(1, bottom - top)) * 2 - 1;
    // 0 in the middle, 1 on the edge of the screen.
    const off = Math.min(1, Math.max(Math.abs(u), Math.abs(v)));
    // Past the edge, for as long as some of it still shows.
    const past = Math.max(left - x, x - right, top - y, y - bottom, 0);
    const shows = Math.max(0, 1 - past / Math.max(1, size));
    const seen = span(size * this.scale(), UNSEEN, PLAIN);
    const near = (1 - (1 - EDGE) * off * off) * this.height() * seen;
    const reach = (carries * this.game.width()) / WORLD_WIDTH;
    const away = reach > 0 ? Math.min(1, past / reach) : 1;
    const gain = Math.max(
      always,
      shows * Math.max(least, near),
      (1 - away) ** 2 * near,
    );
    // Said this way round, a camera without a size yet (NaN) is silent too.
    if (!(gain >= FAINT)) return null;
    const pan = Math.max(-1, Math.min(1, u)) * WIDEST;
    // As long as some of it shows, it is here.
    if (shows > 0 || reach === 0) return { gain, pan };
    return { gain, pan, far: away };
  }

  /** What happens between others, for whoever leans right over it. */
  private murmur(x: number, y: number, size?: number): Heard | null {
    const level = this.others();
    if (!(level > 0)) return null;
    const at = this.atPoint(x, y, { size });
    if (at === null || at.gain * level < FAINT * OTHERS_LEVEL) return null;
    const { gain, pan } = at;
    return { gain: gain * level, pan, far: OTHERS_FAR, others: true };
  }

  private fromSpace(
    x: number,
    y: number,
    zoom: number,
    { size = USUAL_SIZE, carries = 0, always = 0 }: Source,
  ): Heard | null {
    const { width } = this.transform.boundingRect();
    // The far side is far out of the screen.
    const across =
      this.transform.worldToCanvasCoordinates(new Cell(x, y)).x / width;
    const shows = carries > 0 && across >= 0 && across <= 1;
    const gain = Math.max(
      always,
      shows ? SPACE_LEVEL * span(size * zoom, UNSEEN, PLAIN) : 0,
    );
    if (!(gain >= FAINT)) return null;
    const pan = shows ? (across * 2 - 1) * WIDEST : 0;
    return always > 0 ? { gain, pan } : { gain, pan, far: SPACE_FAR };
  }
}
