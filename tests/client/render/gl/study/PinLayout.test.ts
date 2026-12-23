import { type Building, layPins } from "src/client/render/gl/study/PinLayout";
import { describe, expect, it } from "vitest";

const WIDE = 10;
const building = (x: number, y: number, of: Partial<Building> = {}) => ({
  ...{ slot: 0, x, y, owner: 1, kind: 0, stage: 1, state: 0 },
  ...of,
});

/** Numbers without chance: the same crowd every time. */
function crowd(count: number, side: number): Building[] {
  let seed = 7;
  const next = (below: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  return Array.from({ length: count }, () =>
    building(next(side), next(side), { owner: 1 + next(4), kind: next(9) }),
  );
}

describe("the pins of the study view", () => {
  it("stand on their buildings where there is room", () => {
    const pins = layPins([building(20, 20), building(60, 20)], WIDE);
    expect(pins.map(({ x, y, count }) => [x, y, count])).toEqual([
      [20, 20, 1],
      [60, 20, 1],
    ]);
  });

  it("are one for a group of a kind, with its number and its best stage", () => {
    const group = [building(20, 20), building(28, 20, { stage: 3 })];
    expect(layPins(group, WIDE)).toMatchObject([{ x: 20, count: 2, stage: 3 }]);
  });

  it("step aside for another kind or another country", () => {
    for (const of of [{ kind: 5 }, { owner: 2 }]) {
      const pins = layPins([building(20, 20), building(22, 20, of)], WIDE);
      expect(pins).toHaveLength(2);
      expect(pins[1].count).toBe(1);
    }
  });

  it("never lie on each other, however many there are, nor on a name", () => {
    const name = { x: 100, y: 100, halfW: 40, halfH: 12 };
    const pins = layPins(crowd(600, 200), WIDE, [name]);
    expect(pins.length).toBeGreaterThan(30);
    pins.forEach((a, i) => {
      for (const b of pins.slice(i + 1)) {
        const apart = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
        expect(apart).toBeGreaterThanOrEqual(WIDE);
      }
      const inside =
        Math.abs(a.x - name.x) < name.halfW + WIDE / 2 &&
        Math.abs(a.y - name.y) < name.halfH + WIDE / 2;
      expect(inside).toBe(false);
    });
  });
});
