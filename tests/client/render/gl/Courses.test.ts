/**
 * Units as they are drawn: the pathfinder climbs stairs, ships must not.
 */

import { describe, expect, it } from "vitest";
import {
  type Course,
  Courses,
  shortWay,
} from "../../../../src/client/render/gl/units/Courses";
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
  drawn.map((c) => [c.x - c.lastX, c.y - c.lastY]);

/** How much the heading changes in a tick, at the most. */
const swing = (drawn: readonly Course[]) =>
  Math.max(...drawn.map((c) => Math.abs(shortWay(c.heading - c.lastHeading))));

describe("courses", () => {
  it("go straight where the pathfinder climbs stairs", () => {
    const drawn = sail("EENN".repeat(10)).slice(12);
    for (const [dx, dy] of steps(drawn)) {
      expect(dx).toBeCloseTo(0.5);
      expect(dy).toBeCloseTo(-0.5);
    }
    expect(swing(drawn)).toBeLessThan(0.01);
    expect(drawn[0].heading).toBeCloseTo(-Math.PI / 4, 1);
  });

  it("don't hiccup when the ship only moves every other tick", () => {
    const route = "E.E.N.N.".repeat(6);
    const drawn = sail(route, "Aircraft Carrier").slice(24);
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
    const drawn = sail("E".repeat(12) + ".".repeat(8));
    const last = drawn[drawn.length - 1];
    expect(last).toMatchObject({ x: 212, y: 200, lastX: 212, lastY: 200 });
    expect(last.heading).toBeCloseTo(0);
  });

  it("follow each other without a gap", () => {
    const drawn = sail("EENNEENNWWWWSSSS....EEEE");
    for (let i = 1; i < drawn.length; i++) {
      expect(drawn[i].lastX).toBe(drawn[i - 1].x);
      expect(drawn[i].lastY).toBe(drawn[i - 1].y);
      expect(drawn[i].lastHeading).toBe(drawn[i - 1].heading);
    }
  });

  it("turn round in a curve, a carrier slower than a warship", () => {
    const ticks = (unitType: string) => {
      const drawn = sail("E".repeat(20) + "W".repeat(40), unitType).slice(20);
      const turned = drawn.map((c) => Math.abs(shortWay(c.heading)));
      // Always the same way round, never back.
      const signs = new Set(
        drawn
          .map((c) => shortWay(c.heading - c.lastHeading))
          .filter((d) => Math.abs(d) > 0.01)
          .map(Math.sign),
      );
      expect(signs.size).toBe(1);
      const starts = turned.findIndex((a) => a > 0.05);
      return turned.findIndex((a) => a > Math.PI - 0.3) - starts;
    };
    expect(ticks("Warship")).toBeGreaterThanOrEqual(5);
    expect(ticks("Warship")).toBeLessThanOrEqual(9);
    expect(ticks("Aircraft Carrier")).toBeGreaterThan(ticks("Warship"));
  });

  it("don't spin a ship that shuffles on the spot", () => {
    const drawn = sail("E".repeat(10) + "WEEWNSSNEWWE".repeat(4)).slice(16);
    expect(swing(drawn)).toBeLessThan(0.01);
  });

  it("face the way the ship leaves at once", () => {
    expect(sail("N")[0].heading).toBeCloseTo(-Math.PI / 2);
  });

  it("take missiles and trains from tile to tile", () => {
    const [, second] = sail("EE", "Atom Bomb");
    expect(second).toMatchObject({ x: 202, lastX: 201, heading: 0 });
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
});
