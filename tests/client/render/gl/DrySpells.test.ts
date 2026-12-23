import { describe, expect, it } from "vitest";
import {
  RETURNS,
  thinned,
} from "../../../../src/client/render/gl/sky/DrySpells";
import type { Shower } from "../../../../src/client/render/gl/sky/Weather";

const drought = { x: 1000, y: 800, radius: 80, from: 100, until: 250 };
const shower = (x: number, strength = 1): Shower => ({
  key: 1,
  kind: "rain",
  x,
  y: 800,
  wide: 60,
  tall: 40,
  shape: 0,
  mirrored: false,
  strength,
});
/** What is left of a shower whose middle is there, at that second. */
const left = (x: number, second: number) =>
  thinned([shower(x)], [drought], second)[0]?.strength ?? 0;

describe("the rain and the droughts", () => {
  it("does not fall on dry rivers, and falls all the same beside them", () => {
    expect(left(1000, 150)).toBe(0);
    expect(left(1100, 150)).toBe(0);
    expect(left(1125, 150)).toBeCloseTo(0.5);
    expect(left(1141, 150)).toBe(1);
  });

  it("thins out before, and comes back little by little after", () => {
    expect(left(1000, 90)).toBe(1);
    expect(left(1000, 97)).toBeCloseTo(0.5);
    expect(left(1000, 100)).toBe(0);
    expect(left(1000, 250)).toBe(0);
    expect(left(1000, 250 + RETURNS / 2)).toBeCloseTo(0.5);
    expect(left(1000, 250 + RETURNS)).toBe(1);
  });

  it("leaves the sky as it is without any", () => {
    const sky = [shower(1000), shower(0, 0.01)];
    expect(thinned(sky, [], 150)).toBe(sky);
  });
});
