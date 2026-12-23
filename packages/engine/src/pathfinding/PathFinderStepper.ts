import {
  PathFinder,
  PathResult,
  PathStatus,
  SteppingPathFinder,
} from "./types";

export interface StepperConfig<T> {
  equals: (a: T, b: T) => boolean;
  distance?: (a: T, b: T) => number;
  preCheck?: (from: T, to: T) => PathResult<T> | null;
  /**
   * SovNation: whether the way is shut there now, though it was open when the
   * path was planned (the sea freezes). Another path is looked for then.
   */
  blocked?: (node: T) => boolean;
}

/**
 * PathFinderStepper - wraps a PathFinder and provides step-by-step traversal
 *
 * Handles path caching, invalidation, and incremental movement.
 * Generic over any PathFinder<T> implementation.
 */
export class PathFinderStepper<T> implements SteppingPathFinder<T> {
  // Numeric paths (TileRefs) are stored as a Uint32Array: steppers hold their
  // whole path for the unit's entire journey, and paths across large maps run
  // to thousands of nodes, so halving the per-node size matters in aggregate.
  private path: T[] | Uint32Array | null = null;
  private pathIndex = 0;
  private lastTo: T | null = null;
  /** Set when next() left its path for another round a blocked node. The
   *  owner reads it after next(), and clears it. */
  turned = false;
  /** SovNation: how many paths it has followed: what is noted of one of them
   *  (WaterPathFinder.weather) goes with it. */
  followed = 0;

  constructor(
    private finder: PathFinder<T>,
    private config: StepperConfig<T> = { equals: (a, b) => a === b },
  ) {}

  /**
   * Get the next step on the path from `from` to `to`.
   * Returns PathResult with status and optional next node.
   */
  next(from: T, to: T, dist?: number): PathResult<T> {
    // Domain-specific pre-check (validation, cluster, etc.)
    if (this.config.preCheck) {
      const result = this.config.preCheck(from, to);
      if (result) return result;
    }

    if (this.config.equals(from, to)) {
      return { status: PathStatus.COMPLETE, node: to };
    }

    // Distance-based early exit
    if (dist !== undefined && dist > 0 && this.config.distance) {
      if (this.config.distance(from, to) <= dist) {
        return { status: PathStatus.COMPLETE, node: from };
      }
    }

    // Invalidate cache if destination changed
    if (this.lastTo === null || !this.config.equals(this.lastTo, to)) {
      this.path = null;
      this.pathIndex = 0;
      this.lastTo = to;
    }

    // Compute path if not cached
    let planned = false;
    if (this.path === null) {
      if (!this.plan(from, to)) return { status: PathStatus.NOT_FOUND };
      planned = true;
    }
    let path = this.path!;

    const expectedPos = path[this.pathIndex - 1] as T;
    if (this.pathIndex > 0 && !this.config.equals(from, expectedPos)) {
      this.invalidate();
      this.lastTo = to;
      return this.next(from, to, dist);
    }

    // Check if we've reached the end
    if (this.pathIndex >= path.length) {
      return { status: PathStatus.COMPLETE, node: to };
    }

    // Return next step
    let nextNode = path[this.pathIndex] as T;
    if (!planned && this.config.blocked?.(nextNode) === true) {
      // The new path may still begin over a tile that is shut: at the edge
      // of the ice, a ship goes in or out of the last of it.
      this.turned = true;
      this.path = null;
      if (!this.plan(from, to)) return { status: PathStatus.NOT_FOUND };
      path = this.path!;
      if (this.pathIndex >= path.length) {
        return { status: PathStatus.COMPLETE, node: to };
      }
      nextNode = path[this.pathIndex] as T;
    }
    this.pathIndex++;

    return { status: PathStatus.NEXT, node: nextNode };
  }

  /** Plans the path from `from`. False when there is none. */
  private plan(from: T, to: T): boolean {
    let path: T[] | null;
    try {
      path = this.finder.findPath(from, to);
    } catch (err) {
      console.error("PathFinder threw an error during findPath", err);
      return false;
    }
    if (path === null) return false;

    this.path =
      path.length > 0 && typeof path[0] === "number"
        ? new Uint32Array(path as number[])
        : path;
    this.followed++;
    this.pathIndex = 0;
    if (path.length > 0 && this.config.equals(path[0], from)) {
      this.pathIndex = 1;
    }
    return true;
  }

  invalidate(): void {
    this.path = null;
    this.pathIndex = 0;
    this.lastTo = null;
  }

  /** Traversal progress, for game snapshots (see PathfinderSnapshots). */
  getState(): {
    path: T[] | Uint32Array | null;
    pathIndex: number;
    lastTo: T | null;
  } {
    return { path: this.path, pathIndex: this.pathIndex, lastTo: this.lastTo };
  }

  setState(s: {
    path: T[] | Uint32Array | null;
    pathIndex: number;
    lastTo: T | null;
  }): void {
    this.path = s.path;
    this.pathIndex = s.pathIndex;
    this.lastTo = s.lastTo;
  }

  /** The wrapped finder, for snapshots of finders that carry state. */
  innerFinder(): PathFinder<T> {
    return this.finder;
  }

  /**
   * Returns a copy of the active path beginning at the node most recently
   * returned by next(). Returns null when there is no active traversal.
   */
  pathAfterNext(): T[] | Uint32Array | null {
    if (this.path === null || this.pathIndex === 0) return null;
    return this.path.slice(this.pathIndex - 1);
  }

  /**
   * SovNation: plans the route now, for next() to follow, and gives a copy of
   * it, `from` included. Null when there is none.
   */
  setOut(from: T, to: T): T[] | null {
    this.invalidate();
    if (this.config.preCheck?.(from, to)) return null;
    if (!this.plan(from, to)) return null;
    this.lastTo = to;
    const route = Array.from(this.path as T[]);
    return this.pathIndex === 1 ? route : [from, ...route];
  }

  /**
   * SovNation: back from `from` the way it came, for next() to follow. False,
   * and nothing changes, when that way doesn't start at `to`.
   */
  turnRound(from: T, to: T): boolean {
    const { path, pathIndex } = this;
    if (path === null || pathIndex === 0) return false;
    if (!this.config.equals(path[0] as T, to)) return false;
    if (!this.config.equals(path[pathIndex - 1] as T, from)) return false;
    this.path = path.slice(0, pathIndex).reverse();
    this.followed++;
    this.pathIndex = 1;
    this.lastTo = to;
    return true;
  }

  /**
   * SovNation: what is left of the path it follows to `to`, from `from`
   * included; not a copy. Null when it follows none, or isn't on it.
   */
  ahead(from: T, to: T): T[] | Uint32Array | null {
    const { path, pathIndex, lastTo } = this;
    if (path === null || pathIndex === 0 || lastTo === null) return null;
    if (!this.config.equals(lastTo, to)) return null;
    if (!this.config.equals(path[pathIndex - 1] as T, from)) return null;
    return path instanceof Uint32Array
      ? path.subarray(pathIndex - 1)
      : path.slice(pathIndex - 1);
  }

  /** SovNation: another way to the same place, from where it is. */
  follow(path: Uint32Array | T[]): void {
    this.path = path;
    this.followed++;
    this.pathIndex = 1;
  }

  /** Computes a one-shot route without changing the cached route. */
  findPath(from: T | T[], to: T): T[] | null {
    if (this.config.preCheck) {
      const fromArray = Array.isArray(from) ? from : [from];

      const allFailed = fromArray.every((f) => {
        const result = this.config.preCheck!(f, to);
        return result?.status === PathStatus.NOT_FOUND;
      });

      if (allFailed) {
        return null;
      }
    }

    return this.finder.findPath(from, to);
  }
}
