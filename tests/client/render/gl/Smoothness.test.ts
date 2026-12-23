/**
 * Nothing that moves may twitch: every kind of unit is followed at sixty
 * pictures a second, as the shaders draw it, while its game goes straight,
 * climbs stairs, turns, comes in, fights, is late, and goes twice as fast.
 * Between two pictures its speed and its bow may only change little by little,
 * and it never swings to and fro.
 */

import { describe, expect, it } from "vitest";
import { RailroadCache } from "../../../../src/client/render/frame/RailroadCache";
import {
  type Course,
  Courses,
  placeOf,
  shortWay,
  type Way,
} from "../../../../src/client/render/gl/units/Courses";
import {
  Flights,
  type Strip,
} from "../../../../src/client/render/gl/units/Flights";
import { Rails } from "../../../../src/client/render/gl/units/Rails";
import { TickClock } from "../../../../src/client/render/gl/units/TickClock";
import { Timetable } from "../../../../src/client/render/gl/units/Timetable";
import { drawnSize } from "../../../../src/client/render/gl/units/UnitLooks";
import type { UnitState } from "../../../../src/client/render/types";
import type { TrainRun } from "../../../../src/client/view/MotionPlanResolver";

const W = 1000;
const FRAME = 1000 / 60;
/** Pixels a tile, from quite near. */
const PX = 16;
const at = (x: number, y: number) => Math.round(y) * W + Math.round(x);

interface Pace {
  /** Milliseconds between two ticks. */
  ms: (tick: number) => number;
  /** How much of its speed a unit may gain or lose from one picture to the
   *  next, for the ticks alone. */
  gives: number;
}
const PACES: Readonly<Record<string, Pace>> = {
  "that come evenly": { ms: () => 100, gives: 0.03 },
  "that come early and late": {
    ms: (t) => [110, 90, 130, 80, 100, 150, 70, 100, 90, 120][t % 10],
    gives: 0.05,
  },
  "one of which hangs": {
    ms: (t) => (t % 40 === 30 ? 260 : 100),
    gives: 0.22,
  },
  "twice as fast": { ms: () => 50, gives: 0.03 },
};

interface Seen {
  x: number;
  y: number;
  way: number;
}

/** What a tick puts on the screen, by a name of its own. */
type Scene = (
  tick: number,
  courses: Courses,
  over: ReturnType<TickClock["tick"]>,
) => Map<number, Course>;

/** Every picture of it. */
function film(ticks: number, pace: (t: number) => number, scene: Scene) {
  const clock = new TickClock(pace(0));
  const courses = new Courses(W);
  const films = new Map<number, Seen[]>();
  let shows = new Map<number, Course>();
  let due = 0;
  for (let now = 1, tick = 0; tick < ticks; now += FRAME) {
    for (; due <= now && tick < ticks; due += pace(tick++)) {
      const over = clock.tick(due + 1);
      courses.begin(over, tick);
      shows = scene(tick, courses, over);
    }
    const glide = clock.glide(now);
    for (const [id, c] of shows) {
      const seen = films.get(id) ?? [];
      films.set(id, seen);
      seen.push(placeOf(c, glide));
    }
  }
  return [...films.values()];
}

interface Jerks {
  /** Pixels its step changes by from one picture to the next, at the most;
   *  and those its bow does, for turning. */
  step: number;
  turn: number;
  /** Times its bow swings by a pixel, and back within ten ticks. */
  swings: number;
  /** Pixels that count as a swing: ships are steered, and roll a little. */
  least?: number;
}

/** From its middle to its bow, tiles. */
const halfOf = (type: string) => drawnSize(type, PX).length / 2;

function jerksOf(
  seen: readonly Seen[],
  half: number,
  /** Pictures that ten ticks last. */
  second: number,
  least = 1,
): Jerks {
  const bow = half * PX;
  let step = 0;
  let turn = 0;
  let swings = 0;
  let side = 0;
  let top = seen[0].way;
  let since = 0;
  for (let i = 1; i < seen.length; i++) {
    const [a, b, c] = [seen[Math.max(0, i - 2)], seen[i - 1], seen[i]];
    if (i > 1) {
      const [ax, ay] = [b.x - a.x, b.y - a.y];
      const [bx, by] = [c.x - b.x, c.y - b.y];
      step = Math.max(step, Math.hypot(bx - ax, by - ay) * PX);
      const was = shortWay(b.way - a.way);
      turn = Math.max(turn, Math.abs(shortWay(c.way - b.way) - was) * bow);
    }
    const off = shortWay(c.way - top) * bow;
    if (off * side > 0 || (side === 0 && Math.abs(off) > least)) {
      side = Math.sign(off);
      top = c.way;
    } else if (Math.abs(off) > least) {
      if (i - since < second && since > 0) swings++;
      side = Math.sign(off);
      top = c.way;
      since = i;
    }
  }
  return { step, turn, swings };
}

const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  E: [1, 0],
  W: [-1, 0],
  S: [0, 1],
  N: [0, -1],
  ".": [0, 0],
};

/** The tiles of a route, a letter a tick. */
function tilesOf(route: string): number[] {
  let [x, y] = [400, 400];
  return [...route].map((step) => {
    x += STEPS[step][0];
    y += STEPS[step][1];
    return at(x, y);
  });
}

/** A unit that goes from tile to tile, on a way that is known or not; first
 *  seen on the tile `first`. */
function goes(
  unitType: string,
  tiles: readonly number[],
  known = false,
  first = 0,
) {
  const way: Way | undefined = known
    ? { startTick: -first, ticksPerStep: 1, path: tiles }
    : undefined;
  const scene: Scene = (tick, courses) => {
    const n = tick + first;
    const pos = tiles[Math.min(n, tiles.length - 1)];
    const lastPos = tiles[Math.min(Math.max(0, n - 1), tiles.length - 1)];
    const u = { id: 1, unitType, pos, lastPos } as UnitState;
    return new Map([[1, { ...courses.step(u, tick, way) }]]);
  };
  return { ticks: tiles.length + 25, scene };
}

const everyOther = (route: string) => [...route].join(".") + ".";

const ROUTES: Readonly<Record<string, string>> = {
  "straight on": "E".repeat(50),
  "up stairs": "EEENN".repeat(12),
  "on a slant of its own": "EEEENEEENEEEEENEEEENEE".repeat(3),
  "round a corner": "E".repeat(20) + "ESSESSES".repeat(1) + "S".repeat(20),
  "back the way it came": "E".repeat(25) + "S" + "W".repeat(25),
  "in and out of port": "E".repeat(20) + ".".repeat(20) + "N".repeat(20),
  // Round what it shoots at: two tiles there, two tiles back.
  "in a fight":
    "E".repeat(15) + "EN.WS.EE.WN.SW.EN.WW.SE.".repeat(3) + "E".repeat(9),
};
const SHIPS: Readonly<Record<string, readonly [boolean, boolean]>> = {
  // Those of a fleet are steered by the game (tests/SeaTraffic.test.ts).
  Transport: [true, false],
  "Trade Ship": [true, false],
};

/** On a straight line, or a bow, `speed` tiles a tick. */
function flies(speed: number, bow: number, ticks: number): number[] {
  return Array.from({ length: ticks }, (_, t) => {
    const k = t / (ticks - 1);
    const s = speed * (ticks - 1) * k;
    return at(100 + s * 0.9, 300 + s * 0.4 - bow * 4 * k * (1 - k));
  });
}

/** `most`: what its moves may change by from one picture to the next. */
function check(
  type: string,
  speed: number,
  { ticks, scene }: { ticks: number; scene: Scene },
  { ms, gives }: Pace,
  most: Jerks,
) {
  const films = film(ticks, ms, scene);
  expect(films.length).toBeGreaterThan(0);
  // Twice as fast, everything changes in half the pictures.
  const faster = 100 / Math.min(100, ms(0));
  const k = faster ** 2;
  const goes = (speed * PX * FRAME) / 100;
  for (const seen of films) {
    const { step, turn, swings } = jerksOf(
      ...([seen, halfOf(type), 60 / faster, most.least] as const),
    );
    expect(step, "pixels").toBeLessThan((most.step + goes * gives) * k);
    expect(turn, "pixels, of its bow").toBeLessThan(most.turn * k);
    expect(swings, "swings").toBeLessThanOrEqual(most.swings);
  }
}

describe.each(Object.entries(PACES))("ticks %s", (_, pace) => {
  describe.each(Object.entries(SHIPS))("%s", (type, [known, slow]) => {
    it.each(Object.entries(ROUTES))("%s", (_name, route) => {
      const tiles = tilesOf(slow ? everyOther(route) : route);
      const most = { step: 0.2, turn: 0.9, swings: 1, least: 3 };
      check(type, slow ? 0.5 : 1, goes(type, tiles, known), pace, most);
    });
  });

  it.each([
    ["Atom Bomb", 10, 60],
    ["Hydrogen Bomb", 10, 60],
    ["MIRV Warhead", 9, 0],
    ["EMP Missile", 2.6, 0],
    ["Cruise Missile", 3, 0],
    ["Shell", 3, 0],
    ["SAMMissile", 11, 0],
  ])("%s", (type, speed, bow) => {
    const known = type !== "Shell" && type !== "SAMMissile";
    const tiles = flies(speed, bow, 40);
    // It is off as it is first seen, and nothing is drawn once it is there.
    const { scene } = goes(type, tiles, known, 1);
    const most = { step: 0.02 * speed + 0.2, turn: 0.9, swings: 0 };
    check(
      ...([type, speed] as const),
      { ticks: tiles.length - 1, scene },
      ...([pace, most] as const),
    );
  });

  it("a fleet, where the game says its hulls are", () => {
    // Round a wide bend, at the pace of a destroyer alone.
    const hulls = Array.from({ length: 60 }, (_, t) => {
      const a = Math.max(0, t - 20) / 12;
      const way = Math.min(a, 2);
      const on = 36 * Math.sin(way) + 3 * (Math.min(t, 20) - 20);
      const after = 3 * Math.max(0, t - 44);
      return {
        x: 400 + on + Math.cos(way) * after,
        y: 400 + 36 * (1 - Math.cos(way)) + Math.sin(way) * after,
        heading: way,
      };
    });
    const scene: Scene = (tick, courses) => {
      const hull = hulls[Math.min(tick, hulls.length - 1)];
      const pos = at(hull.x, hull.y);
      const u = { id: 1, unitType: "Warship", pos, lastPos: pos, hull };
      const seen = courses.step(u as UnitState, tick);
      expect([seen.x, seen.y]).toEqual([hull.x, hull.y]);
      return new Map([[1, { ...seen }]]);
    };
    const most = { step: 1.6, turn: 1.5, swings: 0 };
    check("Warship", 3, { ticks: 59, scene }, pace, most);
  });

  // On time, or told on the way that rails ahead are shut: where in the path
  // it waits, when it was told, and until when.
  it.each<[string, number[][]]>([
    ["trains", []],
    ["trains that wait in a station", [[88, 9, 110]]],
    ["trains told as late as can be", [[88, 31, 140]]],
    ["trains told as they brake for the station before", [[158, 40, 200]]],
    ["trains that wait behind another", [[68, 15, 110]]],
    ["trains that hardly wait", [[88, 20, 50]]],
    [
      "trains that have to wait for longer",
      [
        [88, 9, 70],
        [88, 47, 120],
      ],
    ],
    [
      "trains that wait twice",
      [
        [158, 10, 190],
        [88, 20, 100],
      ],
    ],
  ])("%s", (_name, waits) => {
    const cache = new RailroadCache(W, 600);
    const leg = (from: [number, number], route: string) => {
      let [x, y] = from;
      return [...route].map((step) => {
        x += STEPS[step][0];
        y += STEPS[step][1];
        return at(x, y);
      });
    };
    // On through a station, at a right angle in the next, back out of the
    // third.
    const legs = [
      leg([200, 200], "E".repeat(60) + "SSESSESS" + "S".repeat(20)),
      leg([263, 226], "S".repeat(40) + "EEES".repeat(6)),
      leg([281, 272], "N".repeat(30) + "E".repeat(20)),
      leg([301, 242], "EWWWWS".slice(1) + "W".repeat(30) + "S".repeat(20)),
    ];
    const path = legs.flat();
    let sum = 0;
    const stops = legs.map((l) => (sum += l.length));
    const cars = [2, 3, 4, 5, 6, 7];
    const line = cache.lineOf(path, stops);
    const runs = waits.map((_, i): TrainRun => ({
      ...{ startTick: 0, speed: 2, path, carUnitIds: cars, stops, line },
      holds: waits.slice(0, i + 1).flat(),
    }));
    const plain: TrainRun = {
      ...{ startTick: 0, speed: 2, path, carUnitIds: cars, stops, line },
    };
    /** What was known of it at a tick. */
    const runAt = (tick: number) =>
      runs[waits.filter(([, from]) => from < tick).length - 1] ?? plain;
    const rails = new Rails(W);
    const units = new Map(
      [1, ...cars].map((id) => [
        id,
        { id, isActive: true, ownerID: 1, pos: path[0] } as UnitState,
      ]),
    );
    const { arrives } = new Timetable(runs[runs.length - 1] ?? plain);
    const ends = Math.ceil(arrives);
    let part = 0;
    const leaps: number[] = [];
    const scene: Scene = (tick, courses, over) => {
      if (tick === ends) units.forEach((u) => (u.reachedTarget = true));
      if (tick === ends) units.forEach((u) => (u.isActive = false));
      const all = rails.step(new Map([[1, runAt(tick)]]), units, tick);
      // A car that turned round out of sight is another one.
      const seen = all.flatMap((v) => {
        v.shows.aim(v.there, over.part);
        const c = { ...courses.place(v.id, v, tick) };
        if (v.jumps) part++;
        if (v.jumps && tick > 0) leaps.push(v.shows.from);
        return v.shows.any ? [[v.id + part * 100, c] as const] : [];
      });
      return new Map(seen);
    };
    // Its way winds, there and there; at the pace it has when it leaves, too.
    const most = { step: 0.45, turn: 0.9, swings: waits.length > 0 ? 2 : 1 };
    check("TrainEngine", 2, { ticks: ends + 30, scene }, pace, most);
    // None of it showed as it turned round.
    expect(leaps.length).toBeGreaterThanOrEqual(7);
    expect(Math.max(...leaps)).toBeLessThanOrEqual(0);
  });

  it.each([
    ["Cargo Plane", 2],
    ["Transport Plane", 1.5],
    ["Bomber", 2],
    ["Fighter Jet", 2.6],
  ])("%s", (type, speed) => {
    const strips = new Map<number, Strip[]>([
      [1, [{ x0: 95, y0: 97, x1: 108, y1: 102 }]],
      [2, [{ x0: 236, y0: 172, x1: 241, y1: 160 }]],
    ]);
    const units = new Map<number, UnitState>();
    const add = (id: number, unitType: string, pos: number) => {
      const u = {
        ...{ id, unitType, pos, lastPos: pos, ownerID: 3, isActive: true },
        ...{ targetable: true, waitTicks: 0, targetTile: null },
        targetUnitId: 2,
      } as unknown as UnitState;
      units.set(id, u);
      return u;
    };
    add(1, "Airport", at(100, 100));
    add(2, "Airport", at(240, 170));
    const u = add(9, type, at(100, 100));
    if (type === "Transport Plane") u.targetTile = at(240, 170);
    let [x, y] = [100, 100];
    const goals =
      type === "Fighter Jet"
        ? [
            [160, 120],
            [170, 160],
            [150, 150],
            [240, 170],
          ]
        : [[240, 170]];
    let courses: Courses | null = null;
    const flights = new Flights(W, {
      runways: (id) => strips.get(id) ?? [],
      courseOf: (id) => courses?.now(id),
      deck: 20,
    });
    const scene: Scene = (tick, all, over) => {
      courses = all;
      const goal = goals[0];
      if (goal && tick > 0) {
        const [dx, dy] = [goal[0] - x, goal[1] - y];
        const d = Math.hypot(dx, dy);
        const go = Math.min(1, speed / d);
        x += dx * go;
        y += dy * go;
        u.lastPos = u.pos;
        u.pos = at(x, y);
        if (go === 1) goals.shift();
      } else if (tick > 0) units.delete(9);
      const flying = flights.step(units, tick);
      flights.glide(flying, over);
      return new Map(
        flying.map((f) => [f.id, { ...all.place(f.id, f, tick) }]),
      );
    };
    // It hunts here and there.
    const dodges = type === "Fighter Jet";
    const swings = dodges ? 2 : 0;
    const most = { step: dodges ? 0.9 : 0.3, turn: 0.9, swings };
    check(type, speed, { ticks: 140, scene }, pace, most);
  });
});
