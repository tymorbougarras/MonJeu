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

  test("as light to the eye on every land that isn't dark itself", () => {
    for (const land of lands.slice(0, 3)) {
      for (const row of [0, 1]) {
        const light = oklab(deepened(land, row))[0];
        expect(Math.abs(light - LIGHTS[row])).toBeLessThan(0.07);
      }
    }
  });

  test("darker than its land, never black", () => {
    // As the screen shows it: the mean of its channels.
    const bright = (c: readonly number[]) => (c[0] + c[1] + c[2]) / 3;
    for (const land of lands) {
      const [soldier, body] = [0, 1].map((row) => deepened(land, row));
      expect(oklab(soldier)[0]).toBeGreaterThan(0.44 * oklab(land)[0]);
      expect(oklab(body)[0]).toBeGreaterThan(oklab(soldier)[0]);
      expect(oklab(body)[0]).toBeLessThan(0.8 * oklab(land)[0]);
      expect(bright(soldier)).toBeGreaterThan(0.32 * bright(land));
    }
  });

  test("each keeps its own hue", () => {
    const hue = (c: readonly [number, number, number]) => {
      const [, a, b] = oklab(c);
      return Math.atan2(b, a);
    };
    for (const land of lands) {
      const turn = hue(deepened(land, 1)) - hue(land);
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
