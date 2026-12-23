/**
 * Ships on the water, as they are drawn: where there is some, and who is in
 * whose way. Those about to touch each other's sides make room, the smaller
 * one more than the greater, the one under way for the one that lies still; the
 * one behind another keeps its distance.
 */

import type { Helm } from "./Helm";

/** Tiles across a square of the sea where ships look for each other. */
const SQUARE = 32;
/** Tiles of water they like to have between their sides. */
const ROOM = 1.5;
/** Ticks ahead they look for others. */
const FORESEES = 5;
/** Tiles of water they like to have from stern to bow. */
const GAP = 7;

/** What the others make a ship do. */
export interface Room {
  /** Tiles to its right it should go to be clear of them. */
  right: number;
  /** Tiles a tick it may make behind the one ahead of it. */
  most: number;
}

export class SeaLanes {
  private isLand: (x: number, y: number) => boolean = () => false;
  /** Who was where in the tick before, and who is where in this one. */
  private before = new Map<number, Helm[]>();
  private now = new Map<number, Helm[]>();
  private tick = -1;

  setShores(isLand: (x: number, y: number) => boolean): void {
    this.isLand = isLand;
  }

  isWater(x: number, y: number): boolean {
    return !this.isLand(Math.floor(x + 0.5), Math.floor(y + 0.5));
  }

  /** Whether water alone lies between two places, but for the last step: a
   *  port is on the shore. */
  isClear(x0: number, y0: number, x1: number, y1: number): boolean {
    const far = Math.hypot(x1 - x0, y1 - y0);
    for (let d = 1.5; d < far - 1.5; d += 1.5) {
      const k = d / far;
      if (!this.isWater(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k)) return false;
    }
    return true;
  }

  /** Once a tick for each ship, when it has moved. */
  add(ship: Helm, tick: number): void {
    this.begin(tick);
    const key = squareOf(ship.x, ship.y);
    const there = this.now.get(key);
    if (there === undefined) this.now.set(key, [ship]);
    else there.push(ship);
  }

  room(ship: Helm, tick: number): Room {
    this.begin(tick);
    const { hull, speed, heading } = ship;
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    let right = 0;
    let upTo = Infinity;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const key = squareOf(ship.x + i * SQUARE, ship.y + j * SQUARE);
        for (const other of this.before.get(key) ?? []) {
          if (other === ship) continue;
          const dx = other.x - ship.x;
          const dy = other.y - ship.y;
          const along = dx * cos + dy * sin;
          const long = (hull.length + other.hull.length) / 2;
          if (along < -long || along > long + speed * FORESEES) continue;
          const across = dy * cos - dx * sin;
          const room = (hull.width + other.hull.width) / 2 + ROOM;
          if (Math.abs(across) >= room) continue;
          const together = Math.cos(other.heading - heading);
          if (along > 0 && together > 0.7 && other.speed > 0.1) {
            // In its wake: it keeps its distance, or swings out to pass one
            // that is much slower.
            const gap = along - long - GAP;
            const pace = other.speed * together;
            upTo = Math.min(upTo, Math.max(0, pace + gap * 0.12));
            if (gap > 0) continue;
          }
          // Dead ahead: each to its right, as at sea.
          const isRight = Math.abs(across) < 0.3 || across < 0;
          const share =
            other.speed < 0.1
              ? 1
              : other.hull.length / (hull.length + other.hull.length);
          const push = (room - Math.abs(across)) * share * 2;
          right += isRight ? push : -push;
        }
      }
    }
    const most = hull.length * 0.6;
    return { right: Math.max(-most, Math.min(most, right)), most: upTo };
  }

  private begin(tick: number): void {
    if (tick === this.tick) return;
    this.tick = tick;
    [this.before, this.now] = [this.now, this.before];
    this.now.clear();
  }
}

function squareOf(x: number, y: number): number {
  return Math.floor(y / SQUARE) * 4096 + Math.floor(x / SQUARE);
}
