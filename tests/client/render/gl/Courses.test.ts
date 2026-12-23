/**
 * Units as they are drawn: the pathfinder climbs stairs, ships must not.
 */

import { describe, expect, it } from "vitest";
import {
  type Course,
  Courses,
  placeOf,
  shortWay,
} from "../../../../src/client/render/gl/units/Courses";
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
    return { ...courses.step(u, tick) };
  });
}

const steps = (drawn: readonly Course[]) =>
  drawn.slice(1).map((c, i) => [c.x - drawn[i].x, c.y - drawn[i].y]);

/** How much the heading changes in a tick, at the most. */
const swing = (drawn: readonly Course[]) =>
  Math.max(
    ...drawn
      .slice(1)
      .map((c, i) => Math.abs(shortWay(c.heading - drawn[i].heading))),
  );

describe("courses", () => {
  it("go straight where the pathfinder climbs stairs", () => {
    const drawn = sail("EENN".repeat(16)).slice(40);
    for (const [dx, dy] of steps(drawn)) {
      expect(dx).toBeCloseTo(0.5);
      expect(dy).toBeCloseTo(-0.5);
    }
    expect(swing(drawn)).toBeLessThan(0.01);
    // Give or take the slack of its bow.
    expect(Math.abs(drawn[0].heading + Math.PI / 4)).toBeLessThan(0.07);
  });

  it("don't hiccup when the ship only moves every other tick", () => {
    const route = "E.E.N.N.".repeat(6);
    const drawn = sail(route, "Aircraft Carrier").slice(34);
    for (const [dx, dy] of steps(drawn)) {
      expect(dx).toBeCloseTo(0.25);
      expect(dy).toBeCloseTo(-0.25);
    }
    expect(swing(drawn)).toBeLessThan(0.02);
  });

  it("hardly sway on any other slant", () => {
    for (const leg of ["EEEENN", "EEEEEENN", "EEEEEEEENN"]) {
      const drawn = sail(leg.repeat(8)).slice(20);
      expect(swing(drawn), leg).toBeLessThan(0.18);
    }
  });

  it("end on the very tile where the ship stops, heading as it came", () => {
    const drawn = sail("E".repeat(12) + ".".repeat(16));
    const last = drawn[drawn.length - 1];
    expect(last).toMatchObject({ x: 212, y: 200, vx: 0, vy: 0, turn: 0 });
    expect(last.lastX).toBeCloseTo(212);
    expect(last.heading).toBeCloseTo(0);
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

  it("turn round in a curve, a carrier slower than a warship", () => {
    const ticks = (unitType: string) => {
      const drawn = sail("E".repeat(20) + "W".repeat(80), unitType).slice(20);
      const turned = drawn.map((c) => Math.abs(shortWay(c.heading)));
      // Always the same way round, never back.
      const signs = new Set(
        drawn
          .map((c) => c.turn)
          .filter((d) => Math.abs(d) > 0.01)
          .map(Math.sign),
      );
      expect(signs.size).toBe(1);
      const starts = turned.findIndex((a) => a > 0.05);
      return turned.findIndex((a) => a > Math.PI - 0.3) - starts;
    };
    // Under two seconds.
    expect(ticks("Warship")).toBeGreaterThanOrEqual(8);
    expect(ticks("Warship")).toBeLessThanOrEqual(18);
    expect(ticks("Aircraft Carrier")).toBeGreaterThan(ticks("Warship"));
  });

  it("don't spin a ship that shuffles on the spot", () => {
    const drawn = sail("E".repeat(10) + "WEEWNSSNEWWE".repeat(4)).slice(16);
    expect(swing(drawn)).toBeLessThan(0.01);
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
      const c = courses.step(known, t, way);
      if (t === 20) expect(c.x).toBeCloseTo(280);
    }
  });

  it("know what shows now from what is gone", () => {
    const courses = new Courses(W);
    const at = (id: number) =>
      ({ id, unitType: "Warship", pos: 5, lastPos: 5 }) as UnitState;
    courses.step(at(1), 49);
    courses.step(at(2), 49);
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
      courses.begin(clock.tick(t * 100));
      const c = courses.step(at(100 + t), t);
      const road = courses.roadOf(1)!;
      const now = placeOf(c, clock.glide(t * 100));
      const next = placeOf(c, clock.glide(t * 100 + 100));
      expect(road.x).toBeCloseTo(now.x);
      expect(road.x + road.dx).toBeCloseTo(next.x, 1);
    }
    const next = placeOf(courses.of(1)!, clock.glide(4100));
    // It is not there any more when this tick comes.
    courses.begin(clock.tick(4100));
    courses.step(at(100, 2), 41);
    expect(courses.roadOf(1)!.x).toBeCloseTo(next.x);
    expect(courses.roadOf(3)).toBeUndefined();
  });
});
