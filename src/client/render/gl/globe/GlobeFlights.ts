/**
 * GlobeFlights — which missiles are in the air, where from, where to and how
 * far, for the arcs of light on the globe. The map moves them along a curve
 * of its own; on the ball they follow the shortest way, out of the air.
 * No WebGL: the ticks and the clock are passed in.
 */

import { moversOf } from "../../frame/UnitStates";
import type { UnitState } from "../../types";
import {
  UT_ATOM_BOMB,
  UT_CRUISE_MISSILE,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_MIRV_WARHEAD,
} from "../../types";

/** How heavy each looks; what isn't listed isn't shown. */
const WEIGHT: Readonly<Record<string, number>> = {
  [UT_ATOM_BOMB]: 1,
  [UT_HYDROGEN_BOMB]: 2,
  [UT_MIRV]: 3,
  [UT_MIRV_WARHEAD]: 0.4,
  [UT_CRUISE_MISSILE]: 0.4,
};
/** Seconds the trail stays once the missile is down. */
const STAYS_S = 1.6;
const TICK_S = 0.1;
/** Last seen past that share of its way, it got there. */
const ARRIVED = 0.9;
/** The most shown at once: the heaviest first. */
export const MOST_FLIGHTS = 96;

export interface Flight {
  readonly id: number;
  readonly weight: number;
  /** Tiles. */
  readonly fromX: number;
  readonly fromY: number;
  toX: number;
  toY: number;
  /** 0..1 at the last two ticks. */
  was: number;
  is: number;
  /** Clock time of the last tick it was seen, and of its end. */
  seenAt: number;
  endedAt: number | null;
}

export class GlobeFlights {
  private readonly flights = new Map<number, Flight>();

  constructor(private readonly mapW: number) {}

  /** Once a tick. `now`: seconds. */
  tick(units: ReadonlyMap<number, UnitState>, now: number): void {
    for (const u of moversOf(units)) {
      if (u.targetTile === null || !u.isActive) continue;
      const weight = WEIGHT[u.unitType];
      if (weight === undefined) continue;
      const x = u.pos % this.mapW;
      const y = Math.floor(u.pos / this.mapW);
      const toX = u.targetTile % this.mapW;
      const toY = Math.floor(u.targetTile / this.mapW);
      const f = this.flights.get(u.id);
      if (f === undefined) {
        this.flights.set(u.id, {
          id: u.id,
          weight,
          fromX: x,
          fromY: y,
          toX,
          toY,
          was: 0,
          is: 0,
          seenAt: now,
          endedAt: null,
        });
        continue;
      }
      f.toX = toX;
      f.toY = toY;
      const whole = Math.hypot(toX - f.fromX, toY - f.fromY);
      const left = Math.hypot(toX - x, toY - y);
      f.was = f.is;
      // It never goes back, even where the map's curve swings wide.
      f.is = Math.max(f.is, whole > 0 ? Math.min(1, 1 - left / whole) : 1);
      f.seenAt = now;
    }
    for (const f of this.flights.values()) {
      if (f.seenAt !== now && f.endedAt === null) f.endedAt = now;
      if (f.endedAt !== null && now - f.endedAt > STAYS_S) {
        this.flights.delete(f.id);
      }
    }
  }

  /** In the air now or just down, the heaviest first. */
  shown(): Flight[] {
    const all = [...this.flights.values()].filter((f) => f.is > 0);
    if (all.length > MOST_FLIGHTS) {
      all.sort((a, b) => b.weight - a.weight);
      all.length = MOST_FLIGHTS;
    }
    return all;
  }

  /** How far it is between two ticks, 0..1. */
  static progress(f: Flight, now: number): number {
    if (f.endedAt !== null) return f.is > ARRIVED ? 1 : f.is;
    const t = Math.min(1, Math.max(0, (now - f.seenAt) / TICK_S));
    return f.was + (f.is - f.was) * t;
  }

  /** Whether it was stopped on its way: it never came near its target. */
  static stopped(f: Flight): boolean {
    return f.endedAt !== null && f.is <= ARRIVED;
  }

  /** How much of its trail is left, 1 while it flies. */
  static left(f: Flight, now: number): number {
    if (f.endedAt === null) return 1;
    return Math.max(0, 1 - (now - f.endedAt) / STAYS_S);
  }
}
