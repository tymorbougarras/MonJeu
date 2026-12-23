/**
 * Units as they are drawn: the pathfinder climbs stairs, ships must not.
 */

import { describe, expect, it } from "vitest";
import {
  Bearing,
  type Course,
  Courses,
  placeOf,
  shortWay,
} from "../../../../src/client/render/gl/units/Courses";
import { STILL } from "../../../../src/client/render/gl/units/Glide";
import { TickClock } from "../../../../src/client/render/gl/units/TickClock";
import type { UnitState } from "../../../../src/client/render/types";

const W = 400;

const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  E: [1, 0],
  W: [-1, 0],
  S: [0, 1],
  N: [0, -1],
  ".": [0, 0],
};

/** Sails `route`, a letter a tick, and tells how it was drawn meanwhile. */
function sail(route: string, unitType = "Warship"): Course[] {
  const courses = new Courses(W);
  let x = 200;
  let y = 200;
  let lastPos = y * W + x;
  return [...route].map((step, tick) => {
    x += STEPS[step][0];
    y += STEPS[step][1];
    const pos = y * W + x;
    const u = { id: 1, unitType, pos, lastPos } as UnitState;
    lastPos = pos;
    courses.begin(STILL, tick);
    return { ...courses.step(u, tick) };
  });
}

const steps = (drawn: readonly Course[]) =>
  drawn.map((c) => [c.x - c.lastX, c.y - c.lastY]);

/** How much the heading changes in a tick, at the most. */
const swing = (drawn: readonly Course[]) =>
  Math.max(...drawn.map((c) => Math.abs(shortWay(c.heading - c.lastHeading))));

const made = (drawn: readonly Course[]) =>
  steps(drawn).map(([dx, dy]) => Math.hypot(dx, dy));

describe("courses", () => {
  it("go straight where the pathfinder climbs stairs", () => {
    for (const unitType of ["Warship", "Trade Ship"]) {
      const drawn = sail("EENN".repeat(25), unitType).slice(50);
      expect(swing(drawn), unitType).toBeLessThan(0.035);
      const [dx, dy] = [0, 1].map(
        (i) => steps(drawn).reduce((sum, s) => sum + s[i], 0) / drawn.length,
      );
      expect(dx, unitType).toBeCloseTo(0.5, 1);
      expect(dy, unitType).toBeCloseTo(-0.5, 1);
    }
  });

  it("don't hiccup when the ship only moves every other tick", () => {
    const route = "E.E.N.N.".repeat(24);
    const drawn = sail(route, "Aircraft Carrier").slice(96);
    const speeds = made(drawn);
    expect(Math.max(...speeds) - Math.min(...speeds)).toBeLessThan(0.15);
    expect(swing(drawn)).toBeLessThan(0.04);
  });

  it("hardly sway on any other slant", () => {
    for (const leg of ["EEEENN", "EEEEEENN", "EEEEEEEENN"]) {
      const drawn = sail(leg.repeat(8)).slice(20);
      expect(swing(drawn), leg).toBeLessThan(0.1);
    }
  });

  it("gather way, and end on the very tile where the ship stops", () => {
    const drawn = sail("E".repeat(40) + ".".repeat(60));
    const speeds = made(drawn);
    expect(speeds[0]).toBeLessThan(0.3);
    expect(speeds[30]).toBeGreaterThan(0.8);
    const last = drawn[drawn.length - 1];
    expect(last).toMatchObject({ x: 240, y: 200, lastX: 240, lastY: 200 });
    expect(last.heading).toBeCloseTo(0);
    // Slower and slower on the way there.
    expect(speeds[44]).toBeLessThan(speeds[38]);
    expect(speeds[52]).toBeLessThan(speeds[44]);
  });

  it("follow each other without a gap", () => {
    const drawn = sail("EENNEENNWWWWSSSS....EEEE");
    for (let i = 1; i < drawn.length; i++) {
      const [was, is] = [drawn[i - 1], drawn[i]];
      expect(is.lastX).toBeCloseTo(was.x);
      expect(is.lastY).toBeCloseTo(was.y);
      expect(shortWay(is.lastHeading - was.heading)).toBeCloseTo(0);
      // As fast as it went, too.
      expect(is.lastVx).toBeCloseTo(was.vx);
      expect(is.lastVy).toBeCloseTo(was.vy);
      expect(is.lastTurn).toBeCloseTo(was.turn);
    }
  });

  it("turn round in a wide curve, a carrier wider than a warship", () => {
    const wide = (unitType: string) => {
      const drawn = sail("E".repeat(40) + "W".repeat(150), unitType);
      let top = 0;
      for (const [i, c] of drawn.entries()) {
        const turned = Math.abs(shortWay(c.heading - c.lastHeading));
        // It never spins on the spot: the slower it goes, the less it turns.
        expect(turned).toBeLessThanOrEqual(made([drawn[i]])[0] * 0.35 + 0.01);
        top = Math.max(top, Math.abs(c.y - 200));
      }
      expect(Math.abs(shortWay(drawn[drawn.length - 1].heading))).toBeCloseTo(
        Math.PI,
        1,
      );
      return top;
    };
    expect(wide("Warship")).toBeGreaterThan(6);
    expect(wide("Aircraft Carrier")).toBeGreaterThan(wide("Warship"));
  });

  it("don't spin a ship that shuffles on the spot", () => {
    const drawn = sail("E".repeat(10) + "WEEWNSSNEWWE".repeat(8)).slice(50);
    expect(swing(drawn)).toBeLessThan(0.05);
  });

  it("face the way the ship leaves at once", () => {
    expect(sail("N")[0].heading).toBeCloseTo(-Math.PI / 2);
  });

  it("take what homes in on something right behind its tiles", () => {
    const drawn = sail("E".repeat(12), "Shell");
    drawn.forEach((c, i) => {
      expect(c.x).toBeCloseTo(201 + i);
      expect(c.vx).toBeCloseTo(1);
      expect(c.heading).toBeCloseTo(0);
    });
  });

  it("sail a way that is known on it, not behind it", () => {
    const courses = new Courses(W);
    const path = Array.from({ length: 60 }, (_, t) => 200 * W + 100 + t);
    const way = { startTick: 0, ticksPerStep: 1, path };
    for (let t = 1; t < 50; t++) {
      const u = { id: 1, unitType: "Transport", pos: path[t] };
      const known = { ...u, lastPos: path[t - 1] } as UnitState;
      courses.begin(STILL, t);
      const c = courses.step(known, t, way);
      if (t > 20) expect(Math.abs(c.x - 100 - t)).toBeLessThan(0.51);
    }
  });

  it("bring a bomb to its target when the game does", () => {
    const courses = new Courses(W);
    const path = Array.from({ length: 21 }, (_, t) => 200 * W + 100 + 9 * t);
    const way = { startTick: 0, ticksPerStep: 1, path };
    for (let t = 1; t <= 20; t++) {
      const u = { id: 1, unitType: "Atom Bomb", pos: path[t] };
      const known = { ...u, lastPos: path[t - 1] } as UnitState;
      courses.begin(STILL, t);
      const c = courses.step(known, t, way);
      if (t === 20) expect(c.x).toBeCloseTo(280);
    }
  });

  it("know what shows now from what is gone", () => {
    const courses = new Courses(W);
    const at = (id: number) =>
      ({ id, unitType: "Warship", pos: 5, lastPos: 5 }) as UnitState;
    courses.begin(STILL, 49);
    courses.step(at(1), 49);
    courses.step(at(2), 49);
    courses.begin(STILL, 50);
    courses.step(at(2), 50);
    expect(courses.now(1)).toBeUndefined();
    expect(courses.now(2)).toBeDefined();
    // It has just sunk: it goes down where it was drawn.
    expect(courses.of(1)).toBeDefined();
    courses.turn(new Map([[2, at(2)]]), 50);
    expect(courses.of(1)).toBeUndefined();
  });

  it("tell where a unit is seen, also just after it is gone", () => {
    const courses = new Courses(W);
    const clock = new TickClock(100);
    const row = 200 * W;
    const at = (x: number, id = 1) =>
      ({
        id,
        unitType: "Warship",
        pos: row + x,
        lastPos: row + x - 1,
      }) as UnitState;
    for (let t = 1; t <= 40; t++) {
      courses.begin(clock.tick(t * 100), t);
      const c = courses.step(at(100 + t), t);
      const road = courses.roadOf(1)!;
      const now = placeOf(c, clock.glide(t * 100));
      const next = placeOf(c, clock.glide(t * 100 + 100));
      expect(road.x).toBeCloseTo(now.x);
      expect(road.x + road.dx).toBeCloseTo(next.x, 1);
    }
    const next = placeOf(courses.of(1)!, clock.glide(4100));
    // It is not there any more when this tick comes.
    courses.begin(clock.tick(4100), 41);
    courses.step(at(100, 2), 41);
    expect(courses.roadOf(1)!.x).toBeCloseTo(next.x);
    expect(courses.roadOf(3)).toBeUndefined();
  });

  it("tell it too when nothing else moves", () => {
    const courses = new Courses(W);
    const clock = new TickClock(100);
    const at = (x: number) =>
      ({ id: 1, unitType: "Warship", pos: x, lastPos: x - 1 }) as UnitState;
    for (let t = 1; t <= 40; t++) {
      courses.begin(clock.tick(t * 100), t);
      courses.step(at(100 + t), t);
    }
    const seen = placeOf(courses.of(1)!, clock.glide(4100));
    courses.begin(clock.tick(4100), 41);
    expect(courses.now(1)).toBeUndefined();
    expect(courses.roadOf(1)!.x).toBeCloseTo(seen.x);
    courses.begin(clock.tick(4200), 42);
    expect(courses.roadOf(1)).toBeUndefined();
  });
});

describe("what comes back into view", () => {
  const FRAME = 100 / 6;
  /** Sails east, a tile every `every` ticks, unseen from tick 60 on for so
   *  many of them; then every picture of it, from its tile. */
  function back(
    unitType: string,
    pace: number,
    unseen: number,
    route: (t: number) => number = (t) => t * pace,
    known = true,
  ) {
    const courses = new Courses(4000);
    const clock = new TickClock(100);
    const tile = (t: number) => 9 * 4000 + 500 + Math.round(route(t));
    const path = Array.from({ length: 300 }, (_, t) => tile(t));
    const way = known ? { startTick: 0, ticksPerStep: 1, path } : undefined;
    const off: number[] = [];
    const paces: number[] = [];
    const bows: number[] = [];
    let was: number | null = null;
    for (let t = 1; t < 120; t++) {
      courses.begin(clock.tick(t * 100), t);
      if (t >= 60 && t < 60 + unseen) continue;
      const u = { id: 1, unitType, pos: tile(t), lastPos: tile(t - 1) };
      const c = courses.step(u as UnitState, t, way);
      if (t < 60) continue;
      for (let k = 0; k < 6; k++) {
        const { x, way: bow } = placeOf(c, clock.glide(t * 100 + k * FRAME));
        if (was !== null) paces.push(x - was);
        off.push(x - 500.5 - route(t));
        bows.push(bow);
        was = x;
      }
    }
    return { off, paces, bows };
  }

  it.each([
    ["Transport", 1, 9],
    ["Trade Ship", 1, 30],
    ["EMP Missile", 2.6, 9],
    ["Atom Bomb", 10, 4],
  ])("is where it is, at its pace: %s", (type, pace, unseen) => {
    const { off, paces } = back(type, pace, unseen);
    // Half a tick behind, and the picture's share of one ahead of that.
    for (const o of off) expect(Math.abs(o)).toBeLessThan(1.6 * pace + 1);
    for (const p of paces) {
      expect(p).toBeGreaterThan((pace / 6) * 0.6);
      expect(p).toBeLessThan((pace / 6) * 1.5);
    }
  });

  it("points the way it goes, not the way it went", () => {
    // It turned round meanwhile.
    const route = (t: number) => (t < 70 ? t : 140 - t);
    const { bows } = back("Aircraft Carrier", 1, 50, route, false);
    for (const b of bows) expect(Math.cos(b)).toBeLessThan(-0.99);
  });

  it("keeps its bow when it has not moved", () => {
    const { bows } = back("Warship", 1, 40, (t) => Math.min(t, 30), false);
    for (const b of bows) expect(Math.cos(b)).toBeGreaterThan(0.99);
  });

  it("is where it was when a replay is wound back", () => {
    for (const to of [195, 170, 140, 100]) {
      const courses = new Courses(W);
      const at = (t: number) => {
        const pos = 9 * W + 50 + t;
        return { id: 1, unitType: "Warship", pos, lastPos: pos - 1 };
      };
      for (let t = 100; t <= 200; t++) {
        courses.begin(STILL, t);
        courses.step(at(t) as UnitState, t);
      }
      courses.begin(STILL, to);
      const c = courses.step(at(to) as UnitState, to);
      expect(Math.abs(c.x - 50 - to)).toBeLessThan(1.1);
    }
  });
});

describe("Bearing", () => {
  it("is the straight line nearest to the last few tiles", () => {
    const b = new Bearing(5);
    const tiles: [number, number][] = [];
    for (let i = 0; i < 40; i++) {
      const tile: [number, number] = [2 * i + (i % 3), 300 - ((i * i) % 11)];
      tiles.push(tile);
      b.add(...tile);
      const last = tiles.slice(-5);
      const n = last.length;
      // What it misses them by: any other line misses by more.
      const misses = (x: number, vx: number, y: number, vy: number) =>
        last.reduce((sum, [tx, ty], k) => {
          const back = n - 1 - k;
          return sum + (x - vx * back - tx) ** 2 + (y - vy * back - ty) ** 2;
        }, 0);
      const least = misses(b.x, b.vx, b.y, b.vy);
      for (const d of [-0.01, 0.01]) {
        expect(misses(b.x + d, b.vx, b.y, b.vy)).toBeGreaterThan(least);
        expect(misses(b.x, b.vx, b.y + d, b.vy)).toBeGreaterThan(least);
        if (n === 1) continue;
        expect(misses(b.x, b.vx + d, b.y, b.vy)).toBeGreaterThan(least);
        expect(misses(b.x, b.vx, b.y, b.vy + d)).toBeGreaterThan(least);
      }
    }
    b.clear();
    b.add(7, 9);
    expect([b.x, b.y, b.vx, b.vy]).toEqual([7, 9, 0, 0]);
  });
});
