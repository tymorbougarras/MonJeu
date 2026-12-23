import { soldiersOf } from "@sovnation/engine-lib/game/ArmyShade";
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
    // Nobody was seen before: they are there, they don't rise from nothing.
    expect(told(p, 9, 3)!.shade).toEqual([200, 200]);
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

  test("the smallest of three is seen again as soon as there is room", () => {
    const p = new ArmyPlaces(64, 64, 8);
    p.step(5, 5, { owners: [1, 2], cells: [4, 4], values: [50, 120] });
    // A larger army passes: nothing more is told of the one it hides.
    p.step(10, 5, none, [3, 1, 4, 5, 0, 60_000, 3]);
    expect(told(p, 4, 1)).toBeNull();
    expect(told(p, 4, 3)!.walk[1]).toBeGreaterThan(100);
    for (const tick of [15, 20, 25]) p.step(tick, 5, none);
    expect(told(p, 4, 1)!.shade[1]).toBe(50);
    expect(told(p, 4, 3)).toBeNull();
  });

  test("a crowd too dense for dots hides nobody: it darkens the land", () => {
    const p = new ArmyPlaces(64, 64, 8);
    const full = p.fullOfWalkers();
    for (const [stand, walk] of [
      [0, full * 0.7],
      [0, full * 1.5],
      [120, full * 2],
    ]) {
      p.step(5, 5, { owners: [7], cells: [9], values: [stand] }, [
        7,
        1,
        9,
        10,
        0,
        walk,
        3,
      ]);
      const { shade, walk: dots } = told(p, 9, 7)!;
      const seen = (dots[1] / 255) * full + soldiersOf(shade[1]) * 64;
      const there = walk + soldiersOf(stand) * 64;
      expect(Math.abs(seen / there - 1)).toBeLessThan(0.05);
    }
    // They have gone: the land is as dark as before.
    p.step(10, 5, none);
    expect(told(p, 9, 7)!.shade[1]).toBe(120);
  });

  test("one army told between two steps goes on from what is drawn of it", () => {
    const p = new ArmyPlaces(64, 64, 8);
    const at = (pair: number[], way: number) =>
      pair[0] + (pair[1] - pair[0]) * way;
    p.onTick(5, 0);
    p.step(5, 5, { owners: [3, 4], cells: [9, 9], values: [200, 80] });
    p.step(10, 5, { owners: [3], cells: [9], values: [100] });
    // Two ticks later, 40 % of the way: 160. Now half of them set off.
    p.between(12, 3, { cells: [9], values: [68] }, [3, 0, 9, 10, 0, 6_000, 3]);
    const { shade, walk } = told(p, 9, 3)!;
    expect(at(shade, 0.4)).toBeCloseTo(160, -0.5);
    expect(shade[1]).toBe(68);
    expect(walk[0]).toBe(0);
    expect(walk[1]).toBeGreaterThan(10);
    // The other army goes on as it was.
    expect(told(p, 9, 4)!.shade).toEqual([80, 80]);
    // The next step starts where this one ends.
    p.step(15, 5, none);
    expect(told(p, 9, 3)!.shade).toEqual([68, 68]);
    expect(told(p, 9, 3)!.walk[1]).toBe(0);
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

  test("a step is played from the tick it comes at to the next, evenly", () => {
    const p = new ArmyPlaces(64, 64, 8);
    for (let tick = 0; tick <= 5; tick++) p.onTick(tick, tick * 100);
    // What the engine did at tick 4 comes once the screen is at 5.
    p.step(4, 5, none);
    const seen = [0, 100, 200, 300, 400].map((ms) => {
      p.onTick(5 + ms / 100, 500 + ms);
      return p.alpha(500 + ms);
    });
    expect(seen.map((a) => Math.round(a * 10))).toEqual([0, 2, 4, 6, 8]);
    expect(p.alpha(999)).toBeCloseTo(1, 1);
  });

  test("a paused game stands still", () => {
    const p = new ArmyPlaces(64, 64, 8);
    p.onTick(20, 1000);
    p.step(19, 5, none);
    p.onTick(21, 1100);
    expect(p.alpha(60_000)).toBeCloseTo(2 / 5, 5);
    expect(p.clock(120_000)).toBe(p.clock(60_000));
  });
});
