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

  describe("the troops a G moves", () => {
    const pull = (
      s: ArmyTintState,
      tick: number,
      cells: number[],
      values: number[],
      flow: number[] = [],
      done = false,
      owner = 3,
    ) => s.applyPull(tick, owner, cells, values, flow, done, tick * 100);

    test("my cells change from tick to tick, on their own clock", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setFocus(3, false, 0);
      s.onTick(10, 1000);
      s.applyStep(10, 5, [3, 5], [9, 20], [200, 100]);
      s.onTick(11, 1100);
      pull(s, 11, [9], [80]);
      // From where the screen showed it (a fifth of the way to 200).
      expect(s.darkness(9, 3, s.mineAlpha(1100))).toBeCloseTo(40, 0);
      expect(s.darkness(9, 3, s.mineAlpha(1150))).toBeCloseTo(60, 0);
      expect(s.darkness(9, 3, s.mineAlpha(1200))).toBeCloseTo(80, 0);
      // The others keep to the field steps.
      expect(s.alpha(1100)).toBeCloseTo(1 / 5, 5);
      // Over: my cells rest where they got, and join the steps again.
      s.onTick(12, 1200);
      pull(s, 12, [], [], [], true);
      expect(s.mineAlpha(1200)).toBe(s.alpha(1200));
      expect(s.darkness(9, 3, s.mineAlpha(1200))).toBeCloseTo(80, 0);
    });

    test("only the cells that changed are sent again", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setFocus(3, false, 0);
      s.applyStep(5, 5, [3], [0], [90]);
      s.onTick(5, 500);
      pull(s, 5, [9], [50]);
      s.takeDirty();
      s.onTick(6, 600);
      pull(s, 6, [18], [50]);
      s.takeDirty();
      s.onTick(7, 700);
      pull(s, 7, [27], [50]);
      // 18 (2, 2) settles, 27 (3, 3) starts.
      expect(s.takeDirty()).toEqual({ x0: 2, y0: 2, x1: 3, y1: 3 });
      expect(s.takeDirty()).toBeNull();
    });

    test("companies walk where the troops do, and leave once nobody does", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setFocus(3, false, 0);
      s.onTick(5, 500);
      pull(s, 5, [], [], [9, 300, 0, 64]);
      expect(s.marching()).toBe(true);
      s.walk(500, 4, 1);
      for (let t = 6; t < 12; t++) {
        s.onTick(t, t * 100);
        pull(s, t, [], [], [9, 300, 0, 64]);
        s.walk(t * 100, 4, 1);
      }
      expect(s.march.count).toBeGreaterThan(0);
      for (let t = 12; t < 60; t++) {
        s.onTick(t, t * 100);
        s.walk(t * 100, 4, 1);
      }
      expect(s.march.count).toBe(0);
      expect(s.marching()).toBe(false);
    });

    test("the pool opens under the cursor, follows it, and closes", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setPool(20, 20, 10);
      expect(s.marching()).toBe(true);
      s.pool(1000);
      let [x, y, r, strength] = s.pool(1100);
      expect([x, y]).toEqual([20, 20]);
      expect(r).toBeGreaterThan(5);
      expect(strength).toBeGreaterThan(0.5);
      s.setPool(40, 20, 12);
      [x, y, r] = s.pool(1150);
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(40);
      s.setPool(0, 0, 0);
      for (let t = 1200; t < 2200; t += 50) [x, y, r, strength] = s.pool(t);
      expect(strength).toBe(0);
      expect(s.marching()).toBe(false);
    });

    test("a landing raises one ring of dust, that fades", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.addImpact(30, 30, 5000, 1000);
      const [x, y, r, light] = s.rings(1100, 0);
      expect([x, y]).toEqual([30, 30]);
      const later = s.rings(1400, 0);
      expect(later[2]).toBeGreaterThan(r);
      expect(later[3]).toBeLessThan(light);
      expect(s.rings(5000, 0)).toEqual([]);
    });
  });
});
