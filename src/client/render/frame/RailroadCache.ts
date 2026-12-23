/**
 * RailroadCache — always-on accumulator for railroad events.
 *
 * The game doesn't expose current railroad state via any API — it only sends
 * construction/destruction/snap delta events. This cache accumulates them
 * every tick so consumers that start later can reconstruct the full set.
 *
 * It works out the line each railroad takes (RailLine.ts), lays it from both
 * ends when it is new, and keeps which tiles there are tracks over.
 */

import {
  GameUpdateType,
  GameUpdateViewData,
  RailroadConstructionUpdate,
  RailroadDestructionUpdate,
  RailroadSnapUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { measure, type RailLine, railLine } from "./RailLine";
import { type TrainWay, trainWay } from "./TrainWay";

/** A railroad as it is drawn. */
export interface LaidRail {
  /** The game's tiles; the line has a point for each. */
  readonly tiles: readonly number[];
  readonly line: RailLine;
  /** 1 where it runs over water, or next to it. */
  readonly bridge: Uint8Array;
  /** The points not laid yet: from `head` on, up to `tail`. */
  head: number;
  tail: number;
}

const RAIL_INCREMENT = 3;

/** A railroad all laid along these tiles. */
export function laidRail(
  tiles: readonly number[],
  mapW: number,
  isWater?: (tile: number) => boolean,
): LaidRail {
  const line = railLine(tiles, mapW, isWater);
  const bridge = new Uint8Array(tiles.length);
  if (isWater !== undefined) {
    for (let i = 0; i < tiles.length; i++) {
      if (!isWater(tileAt(line, i, mapW))) continue;
      bridge[i] = 1;
      if (i > 0) bridge[i - 1] = 1;
      if (i + 1 < tiles.length) bridge[i + 1] = 1;
    }
  }
  return { tiles, line, bridge, head: tiles.length, tail: tiles.length };
}

/** The tile that a point of the line is on. */
const tileAt = ({ xs, ys }: RailLine, i: number, mapW: number) =>
  Math.round(ys[i]) * mapW + Math.round(xs[i]);

export class RailroadCache {
  private readonly laid = new Map<number, LaidRail>();
  /** Those still being laid. */
  private readonly laying = new Set<LaidRail>();

  /**
   * Per-tile reference count. Multiple railroads can share tiles at junctions
   * (near stations). A tile is only cleared from railroadState when its ref
   * count drops to zero.
   */
  private tileRefCount = new Map<number, number>();

  /** By tile: whether tracks run over it (0 or 1), where their lines go. */
  readonly railroadState: Uint8Array;

  /** True if railroadState changed this tick. */
  railroadDirty = false;

  /** The rows it changed in. */
  dirtyRowMin = Infinity;
  dirtyRowMax = -1;

  /** Tile refs revealed by animation this tick (for dust FX). */
  readonly revealedRailTiles: number[] = [];

  /** `resumes`: the rails its very first tick tells of were there before. */
  constructor(
    private readonly mapW: number,
    mapH: number,
    private resumes = false,
    private readonly isWater?: (tile: number) => boolean,
  ) {
    this.railroadState = new Uint8Array(mapW * mapH);
  }

  /** Every railroad by its id. */
  get rails(): ReadonlyMap<number, LaidRail> {
    return this.laid;
  }

  /**
   * The way of a train along the railroads it takes, one after the other.
   * `path`: all their tiles; `stops`: where in it each but the first begins,
   * then its length.
   */
  lineOf(path: ArrayLike<number>, stops: ArrayLike<number>): TrainWay {
    const n = path.length;
    const line: RailLine = {
      xs: new Float32Array(n),
      ys: new Float32Array(n),
      at: new Float32Array(n),
    };
    const tiles = Uint32Array.from(path);
    let from = 0;
    for (let k = 0; k <= stops.length && from < n; k++) {
      const to = k < stops.length ? Math.min(n, stops[k]) : n;
      if (to <= from) continue;
      const leg = railLine(tiles.subarray(from, to), this.mapW, this.isWater);
      line.xs.set(leg.xs, from);
      line.ys.set(leg.ys, from);
      from = to;
    }
    measure(line);
    return trainWay(line, stops);
  }

  /**
   * Process this tick's railroad events and advance animations.
   * Event order matches the upstream game client: Construction → Snap → Destruction.
   */
  apply(gu: GameUpdateViewData): void {
    const constructs = (gu.updates[GameUpdateType.RailroadConstructionEvent] ??
      []) as RailroadConstructionUpdate[];
    for (const evt of constructs) {
      this.addRailroad(evt.id, evt.tiles, this.resumes);
    }
    this.resumes = false;

    const snaps = (gu.updates[GameUpdateType.RailroadSnapEvent] ??
      []) as RailroadSnapUpdate[];
    for (const evt of snaps) {
      this.removeRailroad(evt.originalId);
      this.addRailroad(evt.newId1, evt.tiles1, true);
      this.addRailroad(evt.newId2, evt.tiles2, true);
    }

    const destructs = (gu.updates[GameUpdateType.RailroadDestructionEvent] ??
      []) as RailroadDestructionUpdate[];
    for (const evt of destructs) this.removeRailroad(evt.id);

    this.tickAnimations();
  }

  /**
   * Whether a railroad is still being laid. While none is, a tick without
   * railroad events changes nothing.
   */
  get animating(): boolean {
    return this.laying.size > 0;
  }

  /** Clear the dirty flag after the consumer has uploaded the state. */
  clearDirty(): void {
    this.railroadDirty = false;
    this.dirtyRowMin = Infinity;
    this.dirtyRowMax = -1;
  }

  private write(ref: number, value: number): void {
    if (this.railroadState[ref] === value) return;
    this.railroadState[ref] = value;
    const row = Math.floor(ref / this.mapW);
    if (row < this.dirtyRowMin) this.dirtyRowMin = row;
    if (row > this.dirtyRowMax) this.dirtyRowMax = row;
  }

  reset(): void {
    this.laid.clear();
    this.laying.clear();
    this.tileRefCount.clear();
    this.railroadState.fill(0);
    this.clearDirty();
  }

  // -------------------------------------------------------------------------
  // Private
  // -------------------------------------------------------------------------

  private addRailroad(id: number, tiles: number[], complete: boolean): void {
    const rail = laidRail(tiles, this.mapW, this.isWater);
    this.laid.set(id, rail);
    for (let i = 0; i < tiles.length; i++) {
      const ref = tileAt(rail.line, i, this.mapW);
      this.tileRefCount.set(ref, (this.tileRefCount.get(ref) ?? 0) + 1);
    }
    if (complete) {
      for (let i = 0; i < tiles.length; i++) this.lay(rail, i);
      return;
    }
    rail.head = 0;
    this.laying.add(rail);
  }

  /** Point `i` of a railroad is there from now on; its tile. */
  private lay({ line }: LaidRail, i: number): number {
    const ref = tileAt(line, i, this.mapW);
    this.write(ref, 1);
    this.railroadDirty = true;
    return ref;
  }

  private removeRailroad(id: number): void {
    const rail = this.laid.get(id);
    if (!rail) return;

    // Decrement ref counts; only clear tiles whose count drops to zero
    for (let i = 0; i < rail.tiles.length; i++) {
      const ref = tileAt(rail.line, i, this.mapW);
      const count = (this.tileRefCount.get(ref) ?? 1) - 1;
      if (count <= 0) {
        this.tileRefCount.delete(ref);
        this.write(ref, 0);
      } else {
        this.tileRefCount.set(ref, count);
      }
    }

    this.laid.delete(id);
    this.laying.delete(rail);
    this.railroadDirty = true;
  }

  private tickAnimations(): void {
    this.revealedRailTiles.length = 0;
    for (const rail of this.laying) {
      const last = rail.tail - rail.head <= 2 * RAIL_INCREMENT;
      const from = last ? rail.tail : rail.head + RAIL_INCREMENT;
      const to = last ? rail.tail : rail.tail - RAIL_INCREMENT;
      for (let i = rail.head; i < from; i++) {
        this.revealedRailTiles.push(this.lay(rail, i));
      }
      for (let i = to; i < rail.tail; i++) {
        this.revealedRailTiles.push(this.lay(rail, i));
      }
      rail.head = from;
      rail.tail = to;
      if (last) this.laying.delete(rail);
    }
  }
}
