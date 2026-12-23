import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { MinHeap } from "@sovnation/engine/pathfinding/algorithms/PriorityQueue";

/** The plain heap, node by node swapped: the order every game relies on. */
class SwappingHeap {
  private nodes: number[] = [];
  private keys: number[] = [];

  private swap(i: number, j: number): void {
    [this.nodes[i], this.nodes[j]] = [this.nodes[j], this.nodes[i]];
    [this.keys[i], this.keys[j]] = [this.keys[j], this.keys[i]];
  }

  push(node: number, priority: number): void {
    let i = this.nodes.length;
    this.nodes.push(node);
    this.keys.push(Math.fround(priority));
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.keys[parent] <= this.keys[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const result = this.nodes[0];
    const node = this.nodes.pop()!;
    const key = this.keys.pop()!;
    const size = this.nodes.length;
    if (size === 0) return result;
    this.nodes[0] = node;
    this.keys[0] = key;
    let i = 0;
    for (;;) {
      let least = i;
      for (const child of [2 * i + 1, 2 * i + 2]) {
        if (child < size && this.keys[child] < this.keys[least]) least = child;
      }
      if (least === i) return result;
      this.swap(i, least);
      i = least;
    }
  }

  isEmpty(): boolean {
    return this.nodes.length === 0;
  }
}

describe("MinHeap", () => {
  // Nodes of the same priority must come out in the same order everywhere:
  // the ways ships take depend on it.
  test.each([
    ["many ties", 6, 1],
    ["few ties", 5000, 1],
    ["priorities a Float32Array rounds", 40, 0.1],
  ])("gives the nodes back in the plain heap's order: %s", (_, range, step) => {
    const random = new PseudoRandom(range);
    const heap = new MinHeap(4096);
    const plain = new SwappingHeap();
    const got: number[] = [];
    const expected: number[] = [];
    for (let n = 0; n < 4000; n++) {
      const priority = random.nextInt(0, range) * step;
      heap.push(n, priority);
      plain.push(n, priority);
      if (random.nextInt(0, 3) === 0) {
        got.push(heap.pop());
        expected.push(plain.pop());
      }
    }
    while (!plain.isEmpty()) {
      got.push(heap.pop());
      expected.push(plain.pop());
    }
    expect(heap.isEmpty()).toBe(true);
    expect(got).toEqual(expected);
  });
});
