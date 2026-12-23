/**
 * Ticks don't come evenly; what they move has to go evenly all the same.
 */

import { describe, expect, it } from "vitest";
import {
  Courses,
  placeOf,
  shortWay,
} from "../../../../src/client/render/gl/units/Courses";
import { TickClock } from "../../../../src/client/render/gl/units/TickClock";
import type { UnitState } from "../../../../src/client/render/types";

const W = 4000;
const FRAME = 1000 / 60;

/** Milliseconds between the ticks of a real game, at minute 40. */
const BUSY = [
  183, 217, 167, 67, 217, 100, 183, 150, 117, 117, 117, 83, 117, 100, 183, 50,
  100, 133, 100, 117, 200, 100, 100, 183, 100, 133, 117, 100, 100, 83, 133, 167,
  83, 83, 100, 100, 100, 117, 83, 167, 217, 83, 117, 100, 133, 83, 167, 183,
];

/** Where a unit shows at every picture, going by `route` (tiles, a tick). */
function film(
  gaps: readonly number[],
  route: (tick: number) => [number, number],
  unitType = "Atom Bomb",
): { x: number; y: number; heading: number }[] {
  const clock = new TickClock(100);
  const courses = new Courses(W);
  const shown: { x: number; y: number; heading: number }[] = [];
  let tick = 0;
  let next = 1;
  let course = null as ReturnType<Courses["step"]> | null;
  for (let now = 1; tick < gaps.length; now += FRAME) {
    if (now >= next) {
      courses.begin(clock.tick(now), tick);
      const at = (t: number) => {
        const [x, y] = route(Math.max(0, t));
        return Math.round(y) * W + Math.round(x);
      };
      const u = { id: 1, unitType, pos: at(tick), lastPos: at(tick - 1) };
      course = courses.step(u as UnitState, tick);
      next += gaps[tick++];
    }
    const c = course!;
    const { x, y, way } = placeOf(c, clock.glide(now));
    shown.push({ x: x - 0.5, y: y - 0.5, heading: way });
  }
  return shown;
}

/** Tiles between one picture and the next, once the clock has settled. */
const paces = (shown: readonly { x: number; y: number }[], skip = 60) =>
  shown
    .slice(skip + 1)
    .map((p, i) =>
      Math.hypot(p.x - shown[skip + i].x, p.y - shown[skip + i].y),
    );

describe("the clock of what moves", () => {
  it("keeps an even pace while ticks come early and late", () => {
    const steps = paces(film(BUSY, (t) => [3 * t, 100]));
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    expect(Math.min(...steps)).toBeGreaterThan(mean * 0.2);
    expect(Math.max(...steps)).toBeLessThan(mean * 1.5);
  });

  it("follows the game when it goes faster, and slower", () => {
    const fast = [...Array(20).fill(100), ...Array(40).fill(25)];
    const slow = [...fast, ...Array(30).fill(100)];
    const last = (gaps: readonly number[]) =>
      paces(film(gaps, (t) => [4 * t, 100])).slice(-12);
    for (const step of last(fast)) {
      expect(step).toBeGreaterThan(((4 * FRAME) / 25) * 0.8);
      expect(step).toBeLessThan(((4 * FRAME) / 25) * 1.25);
    }
    for (const step of last(slow)) {
      expect(step).toBeGreaterThan(((4 * FRAME) / 100) * 0.8);
      expect(step).toBeLessThan(((4 * FRAME) / 100) * 1.25);
    }
  });

  const EVEN = FRAME / 100;
  it.each([
    ["the game is slowed down", [...Array(30).fill(33)]],
    ["it went as fast as it could", [...Array(60).fill(16)]],
    [
      "ticks that were held up came at once",
      [...Array(20).fill(100), 1000, ...Array(10).fill(10)],
    ],
  ])("is even again soon when %s", (_, before) => {
    const gaps = [...before, ...Array(14).fill(100)];
    const steps = paces(
      film(gaps, (t) => [t, 100]),
      0,
    );
    // From the fourth tick on.
    for (const step of steps.slice(-Math.floor((10 * 100) / FRAME))) {
      expect(step).toBeGreaterThan(EVEN * 0.6);
      expect(step).toBeLessThan(EVEN * 1.4);
    }
  });

  it("takes a pause for a pause, not for a slower game", () => {
    const steps = paces(
      film([...Array(20).fill(100), 9000, ...Array(20).fill(100)], (t) => [
        3 * t,
        100,
      ]),
      0,
    ).slice(-90);
    for (const step of steps) {
      expect(step).toBeGreaterThan(((3 * FRAME) / 100) * 0.75);
      expect(step).toBeLessThan(((3 * FRAME) / 100) * 1.25);
    }
  });

  it("stops what stops, right where it is", () => {
    const shown = film([...BUSY, ...BUSY], (t) => [Math.min(60, 3 * t), 100]);
    expect(shown[shown.length - 1].x).toBeCloseTo(60);
    // It never goes much further and back.
    expect(Math.max(...shown.map((p) => p.x))).toBeLessThan(62);
  });

  it("never makes a unit jump, whatever it does", () => {
    // Square after square: the worst that can be asked for.
    const square = (t: number): [number, number] => {
      const leg = Math.floor(t / 8) % 4;
      const k = (t % 8) * 2;
      return [
        [500 + k, 500],
        [516, 500 + k],
        [516 - k, 516],
        [500, 516 - k],
      ][leg] as [number, number];
    };
    const shown = film([...BUSY, ...BUSY], square, "Warship");
    expect(Math.max(...paces(shown))).toBeLessThan(0.6);
    for (let i = 61; i < shown.length; i++) {
      const by = shortWay(shown[i].heading - shown[i - 1].heading);
      expect(Math.abs(by)).toBeLessThan(0.15);
    }
  });
});
