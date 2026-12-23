import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import { ColumnState } from "@sovnation/engine-api/game/GameUpdates";
import {
  GARRISON,
  GARRISON_MOST,
  KILL,
  LOSS_CAP,
  MILITIA,
} from "@sovnation/engine-lib/game/Balance";
import {
  contactLosses,
  contactRatio,
  frontCells,
  garrisonOf,
  groundSlowness,
  groundWeight,
  lineSpeed,
  spillOver,
  tileCost,
  verdictOf,
} from "@sovnation/engine-lib/game/Contact";
import { Ground } from "@sovnation/engine-lib/game/Seasons";
import { describe, expect, it } from "vitest";

const HALF = 0.5;

/**
 * A straight front of 40 tiles between `sent` attackers and `held` defenders,
 * nobody coming to help: how deep the line went, second after second, and who
 * is left. `depth` tiles were already taken when it starts.
 */
function front(sent: number, held: number, weight = 1, depth = 0) {
  const militia = MILITIA * 24 * 20;
  const deep = [depth];
  let a = sent;
  let d = held;
  for (let t = 0; t < 60; t += HALF) {
    const on = lineSpeed(contactRatio(a, weight, d + militia));
    const back = on > 0 ? 0 : lineSpeed(contactRatio(d, 1, a));
    const dead = contactLosses(a, d, militia, weight);
    depth = Math.max(0, depth + (on - back) * HALF);
    a -= dead.attacker * HALF;
    d -= dead.defender * HALF;
    deep.push(depth);
  }
  return { at: (s: number) => deep[s / HALF], a, d };
}

const plain = {
  terrain: TerrainType.Plains,
  post: false,
  fallout: 1,
  traitor: 1,
};

describe("the law of the front", () => {
  it("lets three go through one, twenty tiles in twenty seconds", () => {
    const f = front(495_000, 165_000);
    expect(f.at(10)).toBeGreaterThan(9);
    expect(f.at(20)).toBeGreaterThan(19);
    expect(f.at(20)).toBeLessThan(26);
  });

  it("lets two push one back, plainly", () => {
    const f = front(330_000, 165_000);
    expect(f.at(10)).toBeGreaterThan(5.5);
    expect(f.at(20)).toBeGreaterThan(13);
    expect(f.at(20)).toBeLessThan(18);
    // The more numerous lose fewer.
    expect(330_000 - f.a).toBeLessThan(165_000 - f.d);
  });

  it("holds between equals", () => {
    const f = front(165_000, 165_000);
    expect(f.at(60)).toBe(0);
    const few = front(180_000, 165_000);
    expect(few.at(10)).toBe(0);
  });

  it("throws back those who are half as many, up to where they came from", () => {
    const f = front(165_000, 330_000, 1, 10);
    expect(f.at(5)).toBeLessThan(8);
    expect(f.at(15)).toBeLessThan(1);
    expect(f.at(20)).toBe(0);
  });

  it("makes a soldier count for two beside a post, and more on high ground", () => {
    expect(groundWeight(plain)).toBe(1);
    expect(groundWeight({ ...plain, post: true })).toBe(2);
    const mountain = { ...plain, terrain: TerrainType.Mountain };
    expect(groundWeight(mountain)).toBe(1.5);
    expect(groundWeight({ ...mountain, post: true })).toBe(3);
    // Never more than three, whatever adds up.
    expect(
      groundWeight({ ...mountain, post: true, ground: Ground.Polar }),
    ).toBe(3);
    // Two to one does not get through a post.
    const f = front(330_000, 165_000, 2);
    expect(f.at(10)).toBeLessThan(0.1);
  });

  it("is slower on high ground, in mud and in snow", () => {
    const at = (t: TerrainType, g = Ground.Firm) => groundSlowness(t, g, 1);
    expect(at(TerrainType.Plains)).toBe(1);
    expect(at(TerrainType.Highland)).toBe(1.5);
    expect(at(TerrainType.Mountain)).toBe(2);
    expect(at(TerrainType.Plains, Ground.Mud)).toBeGreaterThan(1);
  });

  it("never loses more than what the other can do, nor in a blink", () => {
    const few = contactLosses(1_000, 1_000_000, 0, 1);
    expect(few.attacker).toBeCloseTo(1_000 * KILL * LOSS_CAP);
    expect(few.defender).toBeCloseTo(1_000 * KILL);
  });

  it("is told in one word, the one the line then follows", () => {
    for (const ratio of [0, 0.5, 0.79, 0.81, 1, 1.25, 1.26, 3, Infinity]) {
      const on = lineSpeed(ratio) > 0;
      const back = lineSpeed(1 / ratio) > 0;
      expect(verdictOf(ratio)).toBe(
        on
          ? ColumnState.Advances
          : back
            ? ColumnState.FallsBack
            : ColumnState.Holds,
      );
    }
  });

  it("goes in at once where nobody stands", () => {
    expect(lineSpeed(contactRatio(100_000, 1, 0))).toBeGreaterThan(1.5);
    expect(lineSpeed(contactRatio(0, 1, 0))).toBe(0);
  });

  it("goes faster and faster the more are sent, even at ten to one", () => {
    const speeds = [2, 3, 4, 8, 16, 30].map(lineSpeed);
    for (let i = 1; i < speeds.length; i++) {
      expect(speeds[i]).toBeGreaterThan(speeds[i - 1] * 1.15);
    }
    // Never a flood: ten soldiers on an empty border don't race through.
    expect(lineSpeed(10_000)).toBeLessThan(5);
  });
});

describe("the width of a front", () => {
  it("follows the size of the country, not the number sent", () => {
    expect(frontCells(500)).toBe(4);
    expect(frontCells(20_000)).toBe(4);
    expect(frontCells(100_000)).toBe(10);
    expect(frontCells(390_000)).toBe(20);
    expect(frontCells(2_000_000)).toBe(24);
  });

  it("widens the front when they are too many, and only then", () => {
    const land = 100_000; // It opens with 10 cells.
    expect(spillOver(land, 10, 4)).toBe(10);
    expect(spillOver(land, 10, 0.5)).toBe(10);
    // Half as many again as 4 to 1: half as many cells again.
    expect(spillOver(land, 10, 6)).toBe(15);
    // Far too many: step by step, four times as wide at most.
    expect(spillOver(land, 10, 100)).toBe(16);
    expect(spillOver(land, 38, 100)).toBe(40);
    // Worn out, it draws in again, no narrower than it opened.
    expect(spillOver(land, 30, 2)).toBe(24);
    expect(spillOver(land, 12, 0)).toBe(10);
  });

  it("leaves on the land taken a few times what the country has elsewhere", () => {
    expect(garrisonOf(60_000, 10_000)).toBe(6 * GARRISON);
    expect(garrisonOf(6_000_000, 10_000)).toBe(GARRISON_MOST);
    // Few on a tribe's: nobody takes that back.
    expect(garrisonOf(60_000, 10_000, true)).toBeLessThan(
      garrisonOf(60_000, 10_000),
    );
  });
});

describe("what a tile costs", () => {
  it("nothing can be bought where the line doesn't move", () => {
    expect(tileCost(50_000, 50_000, 1, 20)).toBe(Infinity);
    expect(tileCost(0, 50_000, 1, 20)).toBe(Infinity);
  });

  it("less the more numerous we are, more on slow ground, the garrison on top", () => {
    const [two, three, four] = [2, 3, 4].map((k) =>
      tileCost(k * 50_000, 50_000, 1, 0),
    );
    expect(three).toBeLessThan(two);
    expect(four).toBeLessThan(three);
    expect(tileCost(100_000, 50_000, 3, 0)).toBeCloseTo(3 * two);
    expect(tileCost(100_000, 50_000, 1, 200)).toBeCloseTo(two + 200);
  });
});
