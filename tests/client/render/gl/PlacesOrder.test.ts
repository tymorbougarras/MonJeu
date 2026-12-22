import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { describe, expect, it } from "vitest";
import { inDepth } from "../../../../src/client/render/gl/places/order";

describe("inDepth", () => {
  it("gives the order a plain sort would", () => {
    const random = new PseudoRandom(5);
    const lists = Array.from({ length: 12 }, (_, i) =>
      Array.from({ length: 80 }, (_, j) => ({
        id: `${i}:${j}`,
        x: random.nextInt(0, 40) / 4,
        y: random.nextInt(-20, 200) / 4,
        behind: j % 3 === 0 ? random.nextInt(0, 12) / 4 : undefined,
      })),
    );
    const depth = (t: { y: number; behind?: number }) => t.y - (t.behind ?? 0);
    const sorted = lists
      .flat()
      .sort((a, b) => depth(a) - depth(b) || a.x - b.x)
      .map((t) => t.id);
    expect(inDepth(lists).map((t) => t.id)).toEqual(sorted);
  });

  it("has nothing to say of nothing", () => {
    expect(inDepth([])).toEqual([]);
    expect(inDepth([[], []])).toEqual([]);
  });
});
