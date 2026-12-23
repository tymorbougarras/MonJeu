import {
  groupCounts,
  type Grouped,
} from "src/client/render/gl/passes/PinGroups";
import { describe, expect, it } from "vitest";

const place = (x: number, of: Partial<Grouped> = {}): Grouped => ({
  ...{ x, y: 10, kind: 0, owner: 1, shown: true, reach: 20 },
  ...of,
});
const hidden = { shown: false };

describe("a pin that stands for its group", () => {
  it("counts those behind it, and itself", () => {
    const places = [place(0), place(3, hidden), place(5, hidden), place(90)];
    expect([...groupCounts(places)]).toEqual([3, 1, 1, 1]);
  });

  it("speaks for its own kind and its own country alone", () => {
    const places = [
      place(0),
      place(2, { ...hidden, kind: 1 }),
      place(2, { ...hidden, owner: 2 }),
    ];
    expect([...groupCounts(places)]).toEqual([1, 1, 1]);
  });

  it("counts each once, with the nearest", () => {
    const places = [place(0), place(16), place(10, hidden)];
    expect([...groupCounts(places)]).toEqual([1, 2, 1]);
  });

  it("does not speak for what is far away", () => {
    expect([...groupCounts([place(0), place(30, hidden)])]).toEqual([1, 1]);
  });
});
