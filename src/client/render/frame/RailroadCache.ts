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
import { measure, part, type RailLine, railLine } from "./RailLine";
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

/** A railroad all laid along these tiles, on this line if it has one. */
export function laidRail(
  tiles: readonly number[],
  mapW: number,
  isWater?: (tile: number) => boolean,
  line = railLine(tiles, mapW, isWater),
): LaidRail {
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

/** One name for a railroad whichever way it is gone. */
function nameOf(tiles: ArrayLike<number>): string {
  const [a, b] = [tiles[0], tiles[tiles.length - 1]];
  return `${Math.min(a, b)} ${Math.max(a, b)} ${tiles.length}`;
}

export class RailroadCache {
  private readonly laid = new Map<number, LaidRail>();
  /** By their name; of several with the same, any. */
  private readonly named = new Map<string, LaidRail>();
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
   * The way of a train along the railroads it takes, one after the other, on
   * the very lines they are laid on. `path`: all their tiles; `stops`: where
   * in it each but the first begins, then its length.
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
      this.follow(line, tiles.subarray(from, to), from);
      from = to;
    }
    measure(line);
    return trainWay(line, stops);
  }

  /** Puts these tiles' part of a line into `line`, from `from` on. */
  private follow(line: RailLine, tiles: Uint32Array, from: number): void {
    const n = tiles.length;
    const rail = this.named.get(nameOf(tiles));
    const back = rail !== undefined && rail.tiles[0] !== tiles[0];
    const same = rail?.tiles.every(
      (tile, i) => tile === tiles[back ? n - 1 - i : i],
    );
    const { xs, ys } =
      rail && same ? rail.line : railLine(tiles, this.mapW, this.isWater);
    for (let i = 0; i < n; i++) {
      const k = back && same ? n - 1 - i : i;
      line.xs[from + i] = xs[k];
      line.ys[from + i] = ys[k];
    }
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
    for (const { originalId, newId1, newId2, tiles1, tiles2 } of snaps) {
      // Its tracks stay where they are: a station joined them, that is all.
      const line = this.laid.get(originalId)?.line;
      const n = tiles1.length;
      const [one, two] =
        line?.xs.length === n + tiles2.length
          ? [part(line, 0, n), part(line, n, n + tiles2.length)]
          : [];
      this.removeRailroad(originalId);
      this.addRailroad(newId1, tiles1, true, one);
      this.addRailroad(newId2, tiles2, true, two);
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
    this.named.clear();
    this.laying.clear();
    this.tileRefCount.clear();
    this.railroadState.fill(0);
    this.clearDirty();
  }

  // -------------------------------------------------------------------------
  // Private
  // -------------------------------------------------------------------------

  private addRailroad(
    id: number,
    tiles: number[],
    complete: boolean,
    line?: RailLine,
  ): void {
    const rail = laidRail(tiles, this.mapW, this.isWater, line);
    this.laid.set(id, rail);
    if (tiles.length > 0) this.named.set(nameOf(tiles), rail);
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
    const name = nameOf(rail.tiles);
    if (this.named.get(name) === rail) this.named.delete(name);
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
