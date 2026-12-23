import {
  ArmyPlaces,
  SOLDIERS_A_DOT,
} from "../../src/client/render/gl/passes/ArmyPlaces";

const none = { owners: [], cells: [], values: [] };
/** What cell `c` says of `owner`, before and now: shade, dots that walk. */
function told(p: ArmyPlaces, c: number, owner: number) {
  for (const k of [c * 4, c * 4 + 2]) {
    if (p.standing[k] !== owner) continue;
    const [st, wk, way] = [p.standing[k + 1], p.walking[k], p.walking[k + 1]];
    return {
      shade: [st >> 8, st & 255],
      walk: [wk >> 8, wk & 255],
      way: ((way >> 8) / 256) * 360,
      pace: ((way & 255) / 255) * 4,
    };
  }
  return null;
}

describe("what the drawing of the armies is told", () => {
  test("a shade stays until it changes, and goes from the last to the new", () => {
    const p = new ArmyPlaces(64, 64, 8);
    p.step(5, 5, { owners: [3], cells: [9], values: [200] });
    expect(told(p, 9, 3)!.shade).toEqual([0, 200]);
    p.step(10, 5, none);
    expect(told(p, 9, 3)!.shade).toEqual([200, 200]);
    p.step(15, 5, { owners: [3], cells: [9], values: [0] });
    expect(told(p, 9, 3)!.shade).toEqual([200, 0]);
    p.step(20, 5, none);
    expect(told(p, 9, 3)).toBeNull();
  });

  test("two armies share a cell; the smallest of three has no room", () => {
    const p = new ArmyPlaces(64, 64, 8);
    p.step(5, 5, { owners: [1, 2, 3], cells: [4, 4, 4], values: [50, 120, 9] });
    expect(told(p, 4, 1)!.shade[1]).toBe(50);
    expect(told(p, 4, 2)!.shade[1]).toBe(120);
    expect(told(p, 4, 3)).toBeNull();
  });

  test("a group counts in the cell it leaves and the one it enters, whole", () => {
    const p = new ArmyPlaces(64, 64, 8);
    const full = p.fullOfWalkers();
    expect(full).toBe(256 * SOLDIERS_A_DOT);
    // From cell 9 east to 10, a quarter of the way, 3 tiles a tick.
    p.step(5, 5, none, [7, 1, 9, 10, 0.25, full / 2, 3]);
    const [from, to] = [told(p, 9, 7)!, told(p, 10, 7)!];
    expect(from.walk[1] + to.walk[1]).toBeCloseTo(255 / 2, -0.5);
    expect(from.walk[1] / to.walk[1]).toBeCloseTo(3, 1);
    expect(from.way).toBe(0);
    expect(from.pace).toBeCloseTo(3, 1);
    // Told whole each time: no longer there, it is gone.
    p.step(10, 5, none);
    expect(told(p, 9, 7)!.walk[1]).toBe(0);
    p.step(15, 5, none);
    expect(told(p, 9, 7)).toBeNull();
  });

  test("a paused game stands still", () => {
    const p = new ArmyPlaces(64, 64, 8);
    p.onTick(20, 1000);
    p.step(20, 5, none);
    p.onTick(21, 1100);
    expect(p.alpha(60_000)).toBeCloseTo(2 / 5, 5);
    expect(p.clock(120_000)).toBe(p.clock(60_000));
  });
});
