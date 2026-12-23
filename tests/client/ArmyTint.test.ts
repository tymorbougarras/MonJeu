import { ArmyTintState } from "../../src/client/render/gl/passes/ArmyTint";

describe("ArmyTintState", () => {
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

  test("my army lights up, and fades", () => {
    const s = new ArmyTintState(64, 64, 8);
    expect(s.focus(0)).toBe(0);
    s.setFocus(3, true, 1000);
    expect(s.mine).toBe(3);
    expect(s.focus(1080)).toBeCloseTo(0.5, 5);
    expect(s.focus(1200)).toBe(1);
    s.setFocus(3, false, 2000);
    expect(s.focus(2200)).toBe(0);
  });
});
