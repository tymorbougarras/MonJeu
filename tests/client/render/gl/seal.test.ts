import { describe, expect, it } from "vitest";
import { mouthOf } from "../../../../src/client/render/gl/influence/boom";
import {
  sealAt,
  sealRadius,
} from "../../../../src/client/render/gl/influence/seal";

const embargo = { from: 100, to: 190 };

describe("the arc that closes a port under embargo, from afar", () => {
  it("faces the open sea, close to the shore", () => {
    const mouth = mouthOf({ isLand: (x) => x < 100 }, 98.5, 50.5)!;
    expect(mouth.middle).toBeCloseTo(0);
    expect(sealRadius(mouth)).toBeGreaterThan(3);
    expect(sealRadius(mouth)).toBeLessThan(8.5);
  });

  it("is not there on a river", () => {
    const isLand = (_x: number, y: number) => y < 50 || y > 51;
    expect(mouthOf({ isLand }, 60.5, 49.5)).toBeNull();
  });

  it("is laid outward, stays, and rolls up when it is over", () => {
    expect(sealAt(embargo, 99.9)).toBe(0);
    expect(sealAt(embargo, 101)).toBeGreaterThan(sealAt(embargo, 100.4));
    const whole = sealAt(embargo, 150);
    expect(sealAt(embargo, 189)).toBe(whole);
    expect(sealAt(embargo, 190.6)).toBeGreaterThan(0);
    expect(sealAt(embargo, 190.6)).toBeLessThan(whole);
    expect(sealAt(embargo, 192)).toBe(0);
  });

  it("does not move when nothing should", () => {
    expect(sealAt(embargo, 100.1, true)).toBe(sealAt(embargo, 150));
    expect(sealAt(embargo, 190.1, true)).toBe(0);
  });
});
