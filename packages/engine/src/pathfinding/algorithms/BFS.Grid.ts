/** The queue's length at first. It doubles for a search that needs more. */
const QUEUE = 1 << 12;

// 4-direction grid BFS with stamp-based visited tracking
export class BFSGrid {
  private stamp = 0;

  private readonly visitedStamp: Uint16Array;
  /** Nodes met, the nearest first. */
  private queue = new Int32Array(QUEUE);

  constructor(numNodes: number) {
    this.visitedStamp = new Uint16Array(numNodes);
  }

  /**
   * Grid BFS search with visitor pattern.
   * @param start - Starting node(s)
   * @param maxDistance - Maximum distance to search
   * @param isValidNode - Filter for traversable nodes
   * @param visitor - Called for each node:
   *   - Returns R: Found target, return immediately
   *   - Returns undefined: Valid node, explore neighbors
   *   - Returns null: Reject node, don't explore neighbors
   */
  search<R>(
    width: number,
    height: number,
    start: number | number[],
    maxDistance: number,
    isValidNode: (node: number) => boolean,
    visitor: (node: number, dist: number) => R | null | undefined,
  ): R | null {
    const stamp = this.nextStamp();
    const visitedStamp = this.visitedStamp;
    const lastRowStart = (height - 1) * width;
    const starts = typeof start === "number" ? [start] : start;

    let queue = this.roomFor(starts.length);
    let head = 0;
    let tail = 0;

    for (const s of starts) {
      visitedStamp[s] = stamp;
      queue[tail++] = s;
    }

    // The queue holds the starts, then every node one step away, and so on.
    let dist = 0;
    let nextRing = tail;

    while (head < tail) {
      if (head === nextRing) {
        dist++;
        nextRing = tail;
      }
      const node = queue[head++];

      const result = visitor(node, dist);

      if (result !== null && result !== undefined) {
        return result;
      }

      if (result === null) {
        continue;
      }

      if (dist + 1 > maxDistance) {
        continue;
      }

      if (tail + 4 > queue.length) queue = this.roomFor(tail + 4);
      const x = node % width;

      // North
      if (node >= width) {
        const n = node - width;
        if (visitedStamp[n] !== stamp && isValidNode(n)) {
          visitedStamp[n] = stamp;
          queue[tail++] = n;
        }
      }

      // South
      if (node < lastRowStart) {
        const s = node + width;
        if (visitedStamp[s] !== stamp && isValidNode(s)) {
          visitedStamp[s] = stamp;
          queue[tail++] = s;
        }
      }

      // West
      if (x !== 0) {
        const wv = node - 1;
        if (visitedStamp[wv] !== stamp && isValidNode(wv)) {
          visitedStamp[wv] = stamp;
          queue[tail++] = wv;
        }
      }

      // East
      if (x !== width - 1) {
        const ev = node + 1;
        if (visitedStamp[ev] !== stamp && isValidNode(ev)) {
          visitedStamp[ev] = stamp;
          queue[tail++] = ev;
        }
      }
    }

    return null;
  }

  /** The queue, made longer if it can't hold `nodes`, with what it held. */
  private roomFor(nodes: number): Int32Array {
    let length = this.queue.length;
    if (nodes <= length) return this.queue;
    while (length < nodes) length *= 2;
    const longer = new Int32Array(length);
    longer.set(this.queue);
    return (this.queue = longer);
  }

  private nextStamp(): number {
    this.stamp++;
    if (this.stamp === 0xffff) {
      this.visitedStamp.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }
}
