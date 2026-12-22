import { describe, expect, it } from "vitest";
import {
  Concern,
  concernOf,
  Grade,
  gradeOf,
  gradeShown,
  greatArmy,
  type War,
  warHeat,
} from "../../../../../src/client/render/gl/effects/warHeat";

const war = (more: Partial<War>): War => ({
  sent: 0,
  answer: 0,
  home: 800_000,
  great: 1_000_000,
  mine: 0,
  ...more,
});
const grade = (more: Partial<War>) => gradeOf(warHeat(war(more)));

describe("how fierce a war is", () => {
  it("is nothing without an attack, or against nobody", () => {
    expect(warHeat(war({}))).toBe(0);
    expect(grade({ sent: 500_000, home: 0 })).toBe(Grade.Advance);
  });

  it("needs two crowds to burn", () => {
    expect(grade({ sent: 40_000 })).toBe(Grade.Advance);
    expect(grade({ sent: 90_000 })).toBe(Grade.Skirmish);
    expect(grade({ sent: 40_000, answer: 30_000 })).toBe(Grade.Skirmish);
    expect(grade({ sent: 250_000 })).toBe(Grade.Battle);
    expect(grade({ sent: 400_000, answer: 300_000 })).toBe(Grade.Furnace);
  });

  it("never burns while the attacked country doesn't hit back", () => {
    expect(grade({ sent: 900_000, home: 5_000_000 })).toBe(Grade.Battle);
  });

  it("does not jump because of a first small blow back", () => {
    const before = warHeat(war({ sent: 200_000 }));
    const after = warHeat(war({ sent: 200_000, answer: 10_000 }));
    expect(after - before).toBeLessThan(0.06);
  });

  it("weighs the player's own wars against their own army", () => {
    const small = { sent: 45_000, answer: 40_000, home: 60_000 };
    expect(grade(small)).toBe(Grade.Skirmish);
    expect(grade({ ...small, mine: 100_000 })).toBe(Grade.Furnace);
    // A greater army than the great ones is no reason to see less.
    const big = { sent: 300_000, answer: 300_000 };
    expect(warHeat(war({ ...big, mine: 9_000_000 }))).toBe(warHeat(war(big)));
  });

  it("shows the wars of the others a grade lower", () => {
    expect(concernOf(3, 3, 5)).toBe(Concern.Mine);
    expect(concernOf(3, 4, 3)).toBe(Concern.Mine);
    expect(concernOf(3, 4, 5)).toBe(Concern.Others);
    expect(concernOf(0, 4, 5)).toBe(Concern.Watched);
    expect(gradeShown(1, Concern.Mine)).toBe(Grade.Furnace);
    expect(gradeShown(1, Concern.Watched)).toBe(Grade.Furnace);
    expect(gradeShown(1, Concern.Others)).toBe(Grade.Battle);
    expect(gradeShown(0.5, Concern.Others)).toBe(Grade.Skirmish);
    expect(gradeShown(0.2, Concern.Others)).toBe(Grade.Advance);
    expect(gradeShown(0, Concern.Others)).toBe(Grade.Advance);
  });

  it("takes the average of the five largest armies for a great one", () => {
    expect(greatArmy([])).toBe(0);
    expect(greatArmy([10, 0, 20])).toBe(15);
    expect(greatArmy([1, 9, 2, 8, 3, 7, 4, 6, 5])).toBe(
      (9 + 8 + 7 + 6 + 5) / 5,
    );
  });
});
