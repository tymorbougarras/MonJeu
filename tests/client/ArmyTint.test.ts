import {
  ArmyTintState,
  ARMY_TINT_MAX,
} from "../../src/client/render/gl/passes/ArmyTint";

describe("ArmyTintState", () => {
  test("blends from the last step to the new one with game ticks", () => {
    const s = new ArmyTintState(64, 64, 8);
    s.onTick(10, 0);
    s.applyStep(10, 5, [3], [9], [200]);
    expect(s.darkness(9, 3, 0)).toBe(0);
    expect(s.darkness(9, 3, 1)).toBe(200);
    // Two ticks later (and one tick's time after the second), 3/5 there.
    s.onTick(11, 100);
    s.onTick(12, 200);
    expect(s.alpha(300)).toBeCloseTo(3 / 5, 5);
  });

  test("a paused game stands still", () => {
    const s = new ArmyTintState(64, 64, 8);
    s.onTick(20, 1000);
    s.applyStep(20, 5, [1], [0], [100]);
    s.onTick(21, 1100);
    const a = s.alpha(1150);
    // No tick for a long while: it stops one tick after the last one.
    expect(s.alpha(60_000)).toBeCloseTo(2 / 5, 5);
    expect(s.alpha(120_000)).toBe(s.alpha(60_000));
    expect(a).toBeLessThan(s.alpha(60_000));
  });

  test("two owners share a border cell; a vanished one frees its slot", () => {
    const s = new ArmyTintState(64, 64, 8);
    s.applyStep(5, 5, [1, 2], [4, 4], [50, 120]);
    expect(s.darkness(4, 1, 1)).toBe(50);
    expect(s.darkness(4, 2, 1)).toBe(120);
    s.applyStep(10, 5, [1], [4], [0]);
    s.applyStep(15, 5, [], [], []);
    s.applyStep(20, 5, [7], [4], [80]);
    expect(s.darkness(4, 7, 1)).toBe(80);
    expect(s.darkness(4, 2, 1)).toBe(120);
  });

  test("never darker than ARMY_TINT_MAX: never black", () => {
    expect(ARMY_TINT_MAX).toBeLessThanOrEqual(0.45);
  });
});
