import { describe, expect, it } from "vitest";
import {
  headingByte,
  smoothHeading,
} from "../../../../src/client/render/gl/passes/UnitPass";

const W = 100;
const at = (x: number, y: number) => y * W + x;

describe("unit heading", () => {
  it("takes the first step's direction at once", () => {
    expect(smoothHeading(undefined, at(5, 5), at(6, 5), W)).toBeCloseTo(0);
    expect(smoothHeading(undefined, at(5, 5), at(5, 6), W)).toBeCloseTo(
      Math.PI / 2,
    );
    expect(smoothHeading(undefined, at(5, 5), at(4, 5), W)).toBeCloseTo(
      Math.PI,
    );
  });

  it("keeps its heading while stopped", () => {
    expect(smoothHeading(1.2, at(5, 5), at(5, 5), W)).toBe(1.2);
  });

  it("turns the short way round", () => {
    // From just below +pi (west) to north-west: must not spin through 0.
    const h = smoothHeading(Math.PI - 0.1, at(5, 5), at(4, 4), W);
    expect(Math.abs(h)).toBeGreaterThan(Math.PI - 0.2);
  });

  it("packs a full turn into a byte", () => {
    expect(headingByte(0)).toBe(0);
    expect(headingByte(Math.PI)).toBe(128);
    expect(headingByte(-Math.PI / 2)).toBe(192);
    expect(headingByte(Math.PI * 2 - 0.001)).toBe(0);
  });
});
