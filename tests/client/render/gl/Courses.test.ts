/**
 * Units as they are drawn: the pathfinder climbs stairs, ships must not.
 */

import { FLEET } from "@sovnation/engine-lib/sea/Hulls";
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

const made = (drawn: readonly Course[]) =>
  steps(drawn).map(([dx, dy]) => Math.hypot(dx, dy));

/** How deep two hulls are into each other: over 0, they touch. */
function depth(a: Course, b: Course): number {
  const keel = ({ x, y, heading, helm }: Course) => {
    const half = (helm!.hull.length - helm!.hull.width) / 2;
    return Array.from({ length: 41 }, (_, i) => {
      const at = (i / 20 - 1) * half;
      return [x + Math.cos(heading) * at, y + Math.sin(heading) * at];
    });
  };
  const there = keel(b);
  let least = Infinity;
  for (const [x, y] of keel(a)) {
    for (const [ox, oy] of there) {
      least = Math.min(least, Math.hypot(x - ox, y - oy));
    }
  }
  return (a.helm!.hull.width + b.helm!.hull.width) / 2 - least;
}

describe("a fleet", () => {
  const SHIPS: [string, number, number][] = [
    ["Submarine", 50, -9],
    ["Submarine", 50, 9],
    ["Warship", 30, -18],
    ["Warship", 30, -9],
    ["Warship", 30, 9],
    ["Warship", 30, 18],
    ["Warship", 30, 0],
    ["Aircraft Carrier", 0, 0],
  ];

  /** Sent back and forth, every ship in its turn; `each`: every tick. */
  function sailBack(ticks: number, each: (drawn: Course[]) => void): void {
    const courses = new Courses(1000);
    let gone = 0;
    let way = 1;
    const last = SHIPS.map(() => 0);
    for (let tick = 0; tick < ticks; tick++) {
      if (tick % 110 === 100) way = -way;
      gone += way * 1.8;
      const units = SHIPS.map(([unitType, ahead, abreast], id) => {
        // Its place in the formation is the other way round, too.
        const x = Math.round(500 + gone + ahead * (tick < 110 ? 1 : way));
        const pos = (300 + abreast) * 1000 + x;
        const u = { id, unitType, pos, lastPos: last[id] || pos } as UnitState;
        last[id] = pos;
        return u;
      });
      for (const type of FLEET) {
        for (const u of units) if (u.unitType === type) courses.step(u, tick);
      }
      each(units.map((u) => courses.step(u, tick)));
    }
  }

  it("turns back without two hulls ever touching", () => {
    let touching = 0;
    let turned = 0;
    let before = 0;
    sailBack(700, (drawn) => {
      for (const [i, a] of drawn.entries()) {
        for (const b of drawn.slice(i + 1)) {
          if (depth(a, b) > 0) touching++;
        }
      }
      const { heading } = drawn[drawn.length - 1];
      if (Math.cos(heading) * Math.cos(before) < 0) turned++;
      before = heading;
    });
    expect(touching).toBe(0);
    // It did turn, the carrier too.
    expect(turned).toBeGreaterThanOrEqual(5);
  });
});

describe("courses", () => {
  it("go straight where the pathfinder climbs stairs", () => {
    for (const unitType of ["Warship", "Trade Ship", "Bomber"]) {
      const drawn = sail("EENN".repeat(25), unitType).slice(50);
      expect(swing(drawn), unitType).toBeLessThan(0.03);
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
      expect(drawn[i].lastX).toBe(drawn[i - 1].x);
      expect(drawn[i].lastY).toBe(drawn[i - 1].y);
      expect(drawn[i].lastHeading).toBe(drawn[i - 1].heading);
    }
  });

  it("turn round in a wide curve, a carrier wider than a warship", () => {
    const wide = (unitType: string) => {
      const drawn = sail("E".repeat(40) + "W".repeat(150), unitType);
      let top = 0;
      for (const [i, c] of drawn.entries()) {
        const turned = Math.abs(shortWay(c.heading - c.lastHeading));
        // It never turns faster than it goes.
        expect(turned).toBeLessThanOrEqual(made([drawn[i]])[0] * 0.25 + 0.01);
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
    expect(sail("N", "Bomber")[0].heading).toBeCloseTo(-Math.PI / 2);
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
