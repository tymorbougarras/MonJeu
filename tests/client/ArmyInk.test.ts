import {
  deepened,
  inksOf,
  LIGHTS,
  oklab,
} from "../../src/client/render/gl/passes/ArmyInk";

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];

describe("the colours armies are painted in", () => {
  // Pale and dark countries of a real game.
  const lands = ["#e3c64f", "#adb9fb", "#40984f", "#972e34", "#12622d"].map(
    rgb,
  );

  test("as light to the eye in every country, never black", () => {
    for (const land of lands) {
      for (const light of LIGHTS.slice(0, 2)) {
        const c = deepened(land, light);
        expect(oklab(c)[0]).toBeCloseTo(light, 1);
        expect(Math.max(...c)).toBeGreaterThan(0.08);
      }
    }
  });

  test("each keeps its own hue", () => {
    const hue = (c: readonly [number, number, number]) => {
      const [, a, b] = oklab(c);
      return Math.atan2(b, a);
    };
    for (const land of lands) {
      const turn = hue(deepened(land, LIGHTS[1])) - hue(land);
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(
        0.25,
      );
    }
  });

  test("a row of colours for each light", () => {
    const palette = new Float32Array(4 * 4 * 2);
    palette.set([...lands[0], 1], 2 * 4);
    const inks = inksOf(palette, 4);
    expect(inks).toHaveLength(LIGHTS.length * 4 * 4);
    expect(inks[2 * 4 + 3]).toBe(255);
    expect(inks[3 * 4 + 3]).toBe(0);
  });
});
