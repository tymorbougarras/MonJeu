import { describe, expect, it } from "vitest";
import type { Plate } from "../../../../src/client/render/gl/passes/name-pass";
import { quietNames } from "../../../../src/client/render/gl/passes/name-pass/Quiet";

/** A name ten tiles tall, forty wide, its troops twenty wide under it. */
const plate = (owner: number, x: number, y: number, size: number): Plate => ({
  ...{ owner, x, y, size, line: 10, halfTroops: 10 },
  ...{ left: x - 20, right: x + 20, bottom: y + 15 },
});
const nobody = () => 0;
const none = new Set<number>();

describe("names that lie on each other", () => {
  it("the smaller country's keeps quiet", () => {
    const plates = [plate(1, 0, 0, 5), plate(2, 30, 3, 9)];
    expect([...quietNames(plates, nobody, none)]).toEqual([1]);
  });

  it("leaves names alone that only stand side by side", () => {
    // Beside each other, and one under the other's foot.
    const beside = [plate(1, 0, 0, 5), plate(2, 41, 0, 9)];
    expect(quietNames(beside, nobody, none).size).toBe(0);
    const under = [plate(1, 0, 0, 5), plate(2, 0, 21, 9)];
    expect(quietNames(under, nobody, none).size).toBe(0);
    // A name may stand beside another's troops: they are narrower.
    const steps = [plate(1, 0, 0, 5), plate(2, 31, 10.5, 9)];
    expect(quietNames(steps, nobody, none).size).toBe(0);
  });

  it("a quiet name covers nobody", () => {
    const row = [plate(1, 0, 0, 9), plate(2, 30, 0, 7), plate(3, 60, 0, 5)];
    expect([...quietNames(row, nobody, none)]).toEqual([2]);
  });

  it("mine stays, however small", () => {
    const plates = [plate(1, 0, 0, 5), plate(2, 30, 3, 9)];
    const mine = (owner: number) => (owner === 1 ? 1 : 0);
    expect([...quietNames(plates, mine, none)]).toEqual([2]);
  });

  it("does not blink when two names hardly touch or are as large", () => {
    // They touch by a hair: what was there stays, quiet or not.
    const hair = [plate(1, 0, 0, 5), plate(2, 39.5, 0, 9)];
    expect(quietNames(hair, nobody, none).size).toBe(0);
    expect(quietNames(hair, nobody, new Set([1])).size).toBe(1);
    // One is a little larger than the other, then the other way round.
    const twins = (a: number, b: number) => [
      plate(1, 0, 0, a),
      plate(2, 9, 0, b),
    ];
    expect([...quietNames(twins(9, 9.2), nobody, none)]).toEqual([1]);
    expect([...quietNames(twins(9.4, 9.2), nobody, new Set([1]))]).toEqual([1]);
    expect([...quietNames(twins(12, 9.2), nobody, new Set([1]))]).toEqual([2]);
  });
});
