import { describe, expect, it } from "vitest";
import {
  FIRST_ROUND,
  glintsOf,
  goldLaid,
} from "../../../../src/client/render/gl/influence/glints";
import type { InfluenceVisual } from "../../../../src/client/render/types";

const bounty = {
  visual: { id: 12 } as InfluenceVisual,
  from: 100,
  to: 400,
};
/** Share of ten minutes' worth of tenths of a second with a light running. */
const busy = (ours: boolean) => {
  let lit = 0;
  let all = 0;
  for (let t = 100 + FIRST_ROUND; t < 400; t += 0.1, all++) {
    if (glintsOf(bounty, t, ours).length > 0) lit++;
  }
  return lit / all;
};

describe("the gold on the border of a country with a price on its head", () => {
  it("goes right round once, both ways, from north to south", () => {
    expect(glintsOf(bounty, 99, true)).toEqual([]);
    const [a, b] = glintsOf(bounty, 100.5, true);
    expect([a.way, b.way]).toEqual([1, -1]);
    expect(a.angle).toBeGreaterThan(-Math.PI / 2);
    expect(b.angle).toBeLessThan(-Math.PI / 2);
    const [end] = glintsOf(bounty, 100 + FIRST_ROUND - 1e-6, true);
    expect(end.angle).toBeCloseTo(Math.PI / 2);
  });

  it("leaves gold behind it, which crumbles", () => {
    expect(goldLaid(bounty, 99, true).left).toBe(0);
    const half = goldLaid(bounty, 100 + FIRST_ROUND / 2, true);
    expect(half.round).toBeCloseTo(Math.PI / 2);
    const after = goldLaid(bounty, 100 + FIRST_ROUND + 1, true);
    expect(after.round).toBeGreaterThan(Math.PI);
    expect(after.left).toBeLessThan(half.left);
    expect(goldLaid(bounty, 100 + FIRST_ROUND + 4, true).left).toBe(0);
  });

  it("is paler for a country of no concern", () => {
    const at = 100 + FIRST_ROUND / 2;
    const [ours, others] = [true, false].map((o) => goldLaid(bounty, at, o));
    expect(others.round).toBe(ours.round);
    expect(others.left).toBeLessThan(ours.left);
  });

  it("is rare afterwards, rarer still for a country of no concern", () => {
    expect(busy(true)).toBeGreaterThan(0.1);
    expect(busy(true)).toBeLessThan(0.3);
    expect(busy(false)).toBeLessThan(busy(true));
  });

  it("is the same on every look, and stops with the bounty", () => {
    expect(glintsOf(bounty, 163.4, true)).toEqual(
      glintsOf(bounty, 163.4, true),
    );
    expect(glintsOf(bounty, 400, true)).toEqual([]);
  });
});
