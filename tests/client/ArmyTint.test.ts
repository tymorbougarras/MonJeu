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

    test("soldiers gather while G holds them, and leave once it is over", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setFocus(3, false, 0);
      s.gather({
        x: 40,
        y: 40,
        over: null,
        share: 0.5,
        land: 4000,
        called: [9, 100],
        mine: () => true,
      });
      expect(s.marching()).toBe(true);
      for (let t = 5; t < 12; t++) {
        s.onTick(t, t * 100);
        pull(s, t, [], [], [9, 300, 0, 64]);
        s.walk(t * 100, 4);
      }
      expect(s.march.count).toBeGreaterThan(0);
      s.gather(null);
      for (let t = 12; t < 60; t++) {
        s.onTick(t, t * 100);
        s.walk(t * 100, 4);
      }
      expect(s.march.count).toBe(0);
      expect(s.marching()).toBe(false);
    });

    test("where they leave, only those who stay darken the ground", () => {
      const s = new ArmyTintState(64, 64, 8);
      s.setFocus(3, false, 0);
      s.onTick(10, 1000);
      s.applyStep(10, 5, [3, 3], [9, 10], [200, 90]);
      const told = (t: number, left: number[], cells = [], values = []) => {
        s.onTick(t, t * 100);
        s.applyPull(t, 3, cells, values, [], false, t * 100, left);
      };
      told(15, [9, 40]);
      told(16, [9, 40]);
      expect(s.darkness(9, 3, 1)).toBe(40);
      expect(s.darkness(10, 3, 1)).toBe(90);
      // G's troops are let go there: their shade comes back little by little.
      told(17, [10, 90]);
      expect(s.darkness(9, 3, 1)).toBe(40);
      s.applyStep(20, 5, [3], [9], [180]);
      const half = s.darkness(9, 3, 1);
      expect(half).toBeGreaterThan(50);
      expect(half).toBeLessThan(100);
      for (let t = 25; t < 90; t += 5) s.applyStep(t, 5, [], [], []);
      expect(s.darkness(9, 3, 1)).toBe(180);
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
