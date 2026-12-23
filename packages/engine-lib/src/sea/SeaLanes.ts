/**
 * Ships on the water, as they are drawn: where there is some, and who is in
 * whose way. Those about to touch each other's sides make room, the smaller
 * one more than the greater, the one under way for the one that lies still; the
 * one behind another keeps its distance.
 */

import { cos, hypot, sin } from "../DetMath";
import type { Helm } from "./Helm";

/** Tiles across a square of the sea where ships look for each other. */
const SQUARE = 32;
/** Tiles of water they like to have between their sides. */
const ROOM = 1.5;
/** Ticks ahead they look for others. */
const FORESEES = 5;
/** Tiles of water they like to have from stern to bow. */
const GAP = 7;
/** Tiles of water there always is between two hulls. */
const CLEAR = 0.4;
/** Land closer than this leaves two ships no room to pass (tiles). */
const BANK = 4;
/** Deeper into another hull than it was by more than this, it can't go. */
const HAIR = 1e-3;

/** Tiles within which ships turn together, and radians a tick that are a turn. */
const TOGETHER = 45;
const TURNS = 0.01;

/** What the others make a ship do. */
export interface Room {
  /** Tiles to its right it should go to be clear of them. */
  right: number;
  /** Tiles a tick it may make behind the one ahead of it. */
  most: number;
}

/** Whether a ship keeps out of the water at (x, y), as if it were land. */
export type Bars = (x: number, y: number) => boolean;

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
  isClear(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    bars: Bars | null = null,
  ): boolean {
    const far = hypot(x1 - x0, y1 - y0);
    for (let d = 1.5; d < far - 1.5; d += 1.5) {
      const k = d / far;
      const x = x0 + (x1 - x0) * k;
      const y = y0 + (y1 - y0) * k;
      if (!this.isWater(x, y) || bars?.(x, y)) return false;
    }
    return true;
  }

  /** Whether there is land close by: a canal, a river, a creek. */
  isTight(x: number, y: number): boolean {
    return (
      !this.isWater(x + BANK, y) ||
      !this.isWater(x - BANK, y) ||
      !this.isWater(x, y + BANK) ||
      !this.isWater(x, y - BANK)
    );
  }

  /** Once a tick for each ship, when it has moved. */
  add(ship: Helm, tick: number): void {
    this.begin(tick);
    ship.tick = tick;
    const key = squareOf(ship.x, ship.y);
    const there = this.now.get(key);
    if (there === undefined) this.now.set(key, [ship]);
    else there.push(ship);
  }

  /** It is gone, before anybody has moved in this tick. */
  forget(ship: Helm): void {
    const there = this.now.get(squareOf(ship.x, ship.y));
    const at = there?.indexOf(ship) ?? -1;
    if (at >= 0) there!.splice(at, 1);
  }

  room(ship: Helm, tick: number): Room {
    this.begin(tick);
    const { hull, speed, cosine, sine } = ship;
    let right = 0;
    let upTo = Infinity;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const key = squareOf(ship.x + i * SQUARE, ship.y + j * SQUARE);
        for (const other of this.before.get(key) ?? []) {
          // Those she leads keep out of her way.
          if (other === ship || other.leader === ship) continue;
          const dx = other.x - ship.x;
          const dy = other.y - ship.y;
          const along = dx * cosine + dy * sine;
          const long = (hull.length + other.hull.length) / 2;
          if (along < -long || along > long + speed * FORESEES) continue;
          const across = dy * cosine - dx * sine;
          const room = (hull.width + other.hull.width) / 2 + ROOM;
          if (Math.abs(across) >= room) continue;
          const together = cosine * other.cosine + sine * other.sine;
          if (along > long * 0.6 && together > 0.7 && other.speed > 0.1) {
            // In its wake: it keeps its distance, or swings out to pass one
            // that is much slower.
            const gap = along - long - GAP;
            const pace = other.speed * together;
            upTo = Math.min(upTo, Math.max(pace * 0.5, pace + gap * 0.12));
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

  /**
   * Whether a ship can be there, heading that way, without touching another.
   * Two that lie across each other to begin with, in a crowded port, may only
   * draw apart. Each ship asks before it moves, and not moving is always
   * allowed: so no two of them ever touch.
   */
  isFree(ship: Helm, x: number, y: number, heading: number): boolean {
    return this.blocker(ship, x, y, heading) === null;
  }

  /** The first ship it would touch there, or null. */
  blocker(ship: Helm, x: number, y: number, heading: number): Helm | null {
    for (const all of [this.before, this.now]) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const there = all.get(squareOf(x + i * SQUARE, y + j * SQUARE));
          if (there === undefined) continue;
          for (const other of there) {
            if (other === ship) continue;
            const depth = overlap(ship, x, y, heading, other);
            if (depth <= 0) continue;
            if (
              ship.hull.isSmall &&
              other.hull.isSmall &&
              cos(heading - other.heading) < 0 &&
              this.isTight(x, y)
            ) {
              continue;
            }
            const was = overlap(ship, ship.x, ship.y, ship.heading, other);
            if (depth > was + HAIR) return other;
          }
        }
      }
    }
    return null;
  }

  /** Whether it has had its turn in this tick. */
  hasMoved(ship: Helm): boolean {
    return ship.tick === this.tick;
  }

  /** How far a ship must move to be clear of another that is at (x, y). */
  wayOut(
    ship: Helm,
    other: Helm,
    x: number,
    y: number,
    heading: number,
  ): { dx: number; dy: number } {
    const a = ship.hull;
    const b = other.hull;
    const wide = (a.width + b.width) / 2 + CLEAR + HAIR;
    const la = (a.length - a.width) / 2;
    const lb = (b.length - b.width) / 2;
    const px = ship.x - x;
    const py = ship.y - y;
    const c = cos(heading);
    const s = sin(heading);
    const ax = ship.cosine * la;
    const ay = ship.sine * la;
    // Abeam of the other, on the side it is on, or past its nearer end.
    const side = py * c - px * s < 0 ? -1 : 1;
    let need = 0;
    let past = 0;
    const end = px * c + py * s < 0 ? -1 : 1;
    for (const k of [-1, 1]) {
      const ex = px + ax * k;
      const ey = py + ay * k;
      need = Math.max(need, wide - (ey * c - ex * s) * side);
      past = Math.max(past, wide + lb - (ex * c + ey * s) * end);
    }
    return need <= past
      ? { dx: -s * side * need, dy: c * side * need }
      : { dx: c * end * past, dy: s * end * past };
  }

  /** A ship it touches where it is, or null. */
  touched(ship: Helm): Helm | null {
    const { x, y, heading } = ship;
    for (const all of [this.before, this.now]) {
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const there = all.get(squareOf(x + i * SQUARE, y + j * SQUARE));
          for (const other of there ?? []) {
            if (other === ship) continue;
            if (overlap(ship, x, y, heading, other) > HAIR) return other;
          }
        }
      }
    }
    return null;
  }

  /**
   * The side the ships around are turning to, the greater the more it counts:
   * over 0 to their right. A fleet that turns back turns together, each on the
   * same side: its ships stay as far apart as they were.
   */
  turning(ship: Helm): number {
    let sum = 0;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const key = squareOf(ship.x + i * SQUARE, ship.y + j * SQUARE);
        for (const other of this.before.get(key) ?? []) {
          if (other === ship || Math.abs(other.yaw) < TURNS) continue;
          const d = hypot(other.x - ship.x, other.y - ship.y);
          const near = Math.max(0, 1 - d / TOGETHER);
          sum += Math.sign(other.yaw) * other.hull.length * near;
        }
      }
    }
    return sum;
  }

  private begin(tick: number): void {
    if (tick === this.tick) return;
    this.tick = tick;
    [this.before, this.now] = [this.now, this.before];
    this.now.clear();
  }
}

/** How deep `ship`, were it there, would be into `other`: two round-ended
 *  hulls. Nothing or less when clear water lies between. */
function overlap(
  ship: Helm,
  x: number,
  y: number,
  heading: number,
  other: Helm,
): number {
  const a = ship.hull;
  const b = other.hull;
  const dx = other.x - x;
  const dy = other.y - y;
  const wide = (a.width + b.width) / 2 + CLEAR;
  const far = (a.length + b.length) / 2 + CLEAR;
  if (dx * dx + dy * dy >= far * far) return 0;
  const la = (a.length - a.width) / 2;
  const lb = (b.length - b.width) / 2;
  const isAsItIs = heading === ship.heading;
  const ax = (isAsItIs ? ship.cosine : cos(heading)) * la;
  const ay = (isAsItIs ? ship.sine : sin(heading)) * la;
  const bx = other.cosine * lb;
  const by = other.sine * lb;
  // Two keels that cross.
  const side1 = ax * (dy - by) - ay * (dx - bx);
  const side2 = ax * (dy + by) - ay * (dx + bx);
  const side3 = bx * (-ay - dy) - by * (-ax - dx);
  const side4 = bx * (ay - dy) - by * (ax - dx);
  if (side1 * side2 < 0 && side3 * side4 < 0) return wide;
  return (
    wide -
    Math.min(
      toKeel(dx - bx, dy - by, ax, ay),
      toKeel(dx + bx, dy + by, ax, ay),
      toKeel(-dx - ax, -dy - ay, bx, by),
      toKeel(-dx + ax, -dy + ay, bx, by),
    )
  );
}

/** From a point to the keel that goes from -(kx, ky) to (kx, ky). */
function toKeel(px: number, py: number, kx: number, ky: number): number {
  const long = kx * kx + ky * ky;
  const t =
    long === 0 ? 0 : Math.max(-1, Math.min(1, (px * kx + py * ky) / long));
  return hypot(px - kx * t, py - ky * t);
}

function squareOf(x: number, y: number): number {
  return Math.floor(y / SQUARE) * 4096 + Math.floor(x / SQUARE);
}
