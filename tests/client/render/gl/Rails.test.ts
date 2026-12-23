/**
 * Trains as they are drawn: on their line, in one piece, on time.
 */

import { describe, expect, it } from "vitest";
import { RailroadCache } from "../../../../src/client/render/frame/RailroadCache";
import {
  placeAlong,
  Rails,
  type Vehicle,
} from "../../../../src/client/render/gl/units/Rails";
import { Scope } from "../../../../src/client/render/gl/units/Scope";
import { Timetable } from "../../../../src/client/render/gl/units/Timetable";
import type { UnitState } from "../../../../src/client/render/types";
import type { TrainRun } from "../../../../src/client/view/MotionPlanResolver";

const W = 400;
const tile = (x: number, y: number) => y * W + x;
/** From (100, 100) east, then south, to a station; then on to the south. */
const FIRST = [
  ...Array.from({ length: 41 }, (_, i) => tile(100 + i, 100)),
  ...Array.from({ length: 30 }, (_, i) => tile(140, 101 + i)),
];
const SECOND = Array.from({ length: 60 }, (_, i) => tile(140, 130 + i));
const START = 1000;
const ENGINE = 1;
/** As the game has them: the tail, then the cars from back to front. */
const CARS = [2, 3, 4, 5, 6, 7];
/** From the engine to the tail. */
const ORDER = [1, 7, 6, 5, 4, 3, 2];

function run(...legs: number[][]): TrainRun {
  const path = legs.flat();
  let at = 0;
  const stops = legs.map((leg) => (at += leg.length));
  const line = new RailroadCache(W, 300).lineOf(path, stops);
  return { startTick: START, speed: 2, path, carUnitIds: CARS, stops, line };
}

const alive = (id: number) =>
  ({
    id,
    ownerID: 5,
    isActive: true,
    reachedTarget: false,
    pos: 0,
  }) as UnitState;

/**
 * What is drawn of a train each tick until nothing is. `unit`: what the game
 * says of a unit at a tick; by default, all of it is there until it arrives.
 */
function play(
  way: TrainRun,
  unit: (id: number, tick: number) => UnitState | undefined = (id, tick) => {
    const left = way.stops[way.stops.length - 1] / 2 - (tick - START);
    if (left < -1) return undefined;
    const isActive = left > 0;
    return { ...alive(id), isActive, reachedTarget: !isActive };
  },
): Map<number, Vehicle>[] {
  const rails = new Rails(W);
  const ticks: Map<number, Vehicle>[] = [];
  for (let tick = START; tick < START + 400; tick++) {
    const units = new Map<number, UnitState>();
    for (const id of ORDER) {
      const u = unit(id, tick);
      if (u) units.set(id, u);
    }
    const runs = units.get(ENGINE)?.isActive ? new Map([[ENGINE, way]]) : [];
    const drawn = rails.step(new Map(runs), units, tick);
    if (drawn.length === 0) break;
    ticks.push(new Map(drawn.map((v) => [v.id, copy(v)])));
  }
  return ticks;
}

/** A vehicle is the same object at every tick. */
const copy = (v: Vehicle): Vehicle => Object.assign(Object.create(v), v);

const apart = (a: Vehicle, b: Vehicle) => Math.hypot(a.x - b.x, a.y - b.y);

/** Tiles the engine makes in each tick. */
const paces = (ticks: readonly Map<number, Vehicle>[]) =>
  ticks.flatMap((t, i) => {
    const now = t.get(ENGINE);
    const was = i > 0 ? ticks[i - 1].get(ENGINE) : undefined;
    return now && was ? [apart(now, was)] : [];
  });

describe("a train on its rails", () => {
  it("pulls away, runs, brakes, and is there on time", () => {
    const ticks = play(run(FIRST));
    const v = paces(ticks);
    const arrives = Math.ceil(FIRST.length / 2);
    expect(v[0]).toBeLessThan(0.5);
    const top = Math.max(...v);
    expect(top).toBeGreaterThan(2);
    expect(top).toBeLessThan(4);
    expect(v[arrives - 2]).toBeLessThan(top * 0.6);
    // Never a jolt.
    for (let i = 1; i < arrives; i++) {
      expect(Math.abs(v[i] - v[i - 1])).toBeLessThan(0.45);
    }
    const there = ticks[arrives].get(ENGINE)!;
    expect(Math.hypot(there.x - 140, there.y - 130)).toBeLessThan(1.2);
  });

  it("slows down past the stations on its way, on time there too", () => {
    const ticks = play(run(FIRST, SECOND));
    const v = paces(ticks);
    const passes = Math.round(FIRST.length / 2);
    const there = ticks[passes].get(ENGINE)!;
    expect(Math.hypot(there.x - 140, there.y - 130)).toBeLessThan(1.5);
    expect(v[passes]).toBeLessThan(1.4);
    expect(Math.max(...v.slice(0, passes))).toBeGreaterThan(2);
    expect(Math.max(...v.slice(passes))).toBeGreaterThan(2);
  });

  it("is always in one piece, every car on the line and along it", () => {
    const way = run(FIRST, SECOND);
    for (const t of play(way)) {
      for (let i = 1; i < ORDER.length; i++) {
        const a = t.get(ORDER[i - 1]);
        const b = t.get(ORDER[i]);
        if (!a || !b || b.there < 1 || a.there < 1) continue;
        const long = b.car.behind - a.car.behind;
        expect(apart(a, b)).toBeGreaterThan(long - 0.25);
        expect(apart(a, b)).toBeLessThan(long + 0.25);
        // It points at the one ahead, but for the bend between them.
        const way = Math.atan2(a.y - b.y, a.x - b.x);
        expect(Math.cos(way - b.heading)).toBeGreaterThan(0.93);
      }
    }
  });

  it("passes one that comes the other way on a track of its own", () => {
    const there = play(run(FIRST));
    const back = play(run([...FIRST].reverse()));
    const car = 0.75; // tiles, the widest there is
    let met = 0;
    for (let i = 0; i < Math.min(there.length, back.length); i++) {
      for (const a of there[i].values()) {
        for (const b of back[i].values()) {
          const near = apart(a, b);
          if (near < 3) met++;
          expect(near).toBeGreaterThan(car);
        }
      }
    }
    expect(met).toBeGreaterThan(10);
    // Both on the right of the line: eastwards that is south, on the map.
    expect(there[8].get(ENGINE)!.y).toBeCloseTo(100 + 5.5 / 12, 1);
    const home = back.find((t) => (t.get(ENGINE)?.x ?? 400) < 112)!;
    expect(home.get(ENGINE)!.y).toBeCloseTo(100 - 5.5 / 12, 1);
  });

  it("comes out of the station car by car, and goes in the same way", () => {
    const ticks = play(run(FIRST));
    const whole = (t: Map<number, Vehicle>) =>
      ORDER.map((id) => (t.get(id)?.there ?? 0) >= 1);
    expect(whole(ticks[0]).filter(Boolean)).toHaveLength(0);
    const left = whole(ticks[12]);
    expect(left[0]).toBe(true);
    expect(left[6]).toBe(false);
    // The game is done with it, and it still rolls in.
    const arrives = Math.ceil(FIRST.length / 2);
    const enters = whole(ticks[arrives + 6]);
    expect(enters[0]).toBe(false);
    expect(enters[6]).toBe(true);
    expect(ticks.length - arrives).toBeGreaterThan(12);
    expect(ticks.length - arrives).toBeLessThan(26);
  });

  it("slows down and fades when it is called off", () => {
    const ticks = play(run(FIRST), (id, tick) => {
      if (tick > START + 21) return undefined;
      const isActive = tick < START + 20;
      return { ...alive(id), isActive, reachedTarget: !isActive };
    });
    expect(ticks.length).toBeGreaterThan(22);
    expect(ticks.length).toBeLessThan(32);
    expect(ticks[ticks.length - 1].get(ENGINE)!.there).toBeLessThan(0.3);
    const v = paces(ticks);
    expect(v[v.length - 1]).toBeLessThan(v[18] / 2);
  });

  it("leaves what is blown up to the effects", () => {
    // One car first, then all of it.
    const ticks = play(run(FIRST), (id, tick) => {
      const hit = START + (id === 5 ? 18 : 24);
      if (tick > hit) return undefined;
      return { ...alive(id), isActive: tick < hit };
    });
    expect(ticks[17].has(5)).toBe(true);
    expect(ticks[18].has(5)).toBe(false);
    expect(ticks[18].size).toBe(6);
    expect(ticks).toHaveLength(24);
  });

  it("is where it should be when a game is resumed", () => {
    const way = run(FIRST, SECOND);
    const units = new Map(ORDER.map((id) => [id, alive(id)]));
    const late = new Rails(W).step(new Map([[ENGINE, way]]), units, START + 25);
    const from = play(way)[25];
    const drawn = ({ x, y, heading, vx, vy, turn, there, rank }: Vehicle) => ({
      ...{ x, y, heading, vx, vy, turn, there, rank },
    });
    expect(late).toHaveLength(ORDER.length);
    for (const v of late) expect(drawn(v)).toEqual(drawn(from.get(v.id)!));
  });

  it("waits in a station before rails that are shut", () => {
    const at = FIRST.length;
    const until = START + 150;
    const plain = new Timetable(run(FIRST, SECOND));
    const told = START + 12;
    const waits = { ...run(FIRST, SECOND), holds: [at, told, until] };
    const times = new Timetable(waits);
    // Nobody knew before.
    expect(times.at(told - 1)).toBe(plain.at(told - 1));
    const [stand] = waits.line.stands;
    for (const t of [START + at / 2 + 8, START + 100, until]) {
      expect(times.at(t)).toBeCloseTo(stand, 4);
    }
    expect(times.at(until + 10)).toBeGreaterThan(stand + 1);
    // Then it takes as long as ever.
    expect(times.arrives).toBe(until + SECOND.length / 2);
    // Behind another train, on the open line.
    const second = { ...waits, holds: [at - 20, told, until] };
    const place = new Timetable(second).at(START + 100);
    expect(place).toBeLessThan(stand - 15);
    expect(place).toBeGreaterThan(stand - 25);

    // The news comes when it stands already.
    const more = [at, START + 120, START + 300];
    const longer = new Timetable({
      ...waits,
      holds: [...waits.holds, ...more],
    });
    for (const t of [START + 100, until, until + 60, START + 300]) {
      expect(longer.at(t)).toBeCloseTo(stand, 4);
    }
    expect(longer.arrives).toBe(START + 300 + SECOND.length / 2);
  });

  it("keeps its cars when it is told to wait", () => {
    const way = run(FIRST, SECOND);
    const units = new Map(ORDER.map((id) => [id, alive(id)]));
    const rails = new Rails(W);
    let before = rails.step(new Map([[ENGINE, way]]), units, START + 20);
    for (let tick = START + 21; tick < START + 200; tick++) {
      const told = tick > START + 24;
      const holds = [FIRST.length, START + 24, START + 150];
      const now = told ? { ...way, holds } : way;
      const seen = rails.step(new Map([[ENGINE, now]]), units, tick);
      if (tick === START + 25)
        before.forEach((v, i) => expect(seen[i]).toBe(v));
      before = seen;
      // The plan is told anew each time here: it changes nothing.
      const mid = START + 100;
      if (tick === mid) expect(Math.hypot(seen[0].vx, seen[0].vy)).toBe(0);
    }
  });

  it("goes straight on beyond the ends of its line", () => {
    const { line } = run(FIRST);
    expect(placeAlong(line, -2)).toEqual([98, 100]);
    const [x, y] = placeAlong(line, line.at[line.at.length - 1] + 2);
    expect(x).toBeCloseTo(140);
    expect(y).toBeCloseTo(132);
  });
});

describe("a train nobody sees", () => {
  /** Where the game has a train of 2 tiles a tick, its cars one behind the
   *  other. */
  const units = (tick: number, lost: readonly number[] = []) =>
    new Map(
      ORDER.filter((id) => !lost.includes(id)).map((id, i) => {
        const at = Math.max(0, 2 * (tick - START) - 2 * i);
        return [id, { ...alive(id), pos: FIRST[at] }];
      }),
    );
  const scopeOf = (minX: number, maxX: number) => {
    const scope = new Scope();
    scope.around({ minX, maxX, minY: 90, maxY: 110 });
    return scope;
  };
  const far = scopeOf(300, 390);
  const near = scopeOf(90, 160);

  it("is not worked out, nor the way it takes", () => {
    const way = run(FIRST);
    let asked = 0;
    const lazy: TrainRun = {
      ...way,
      get line() {
        asked++;
        return way.line;
      },
    };
    const runs = new Map([[ENGINE, lazy]]);
    const rails = new Rails(W);
    for (let t = START; t < START + 10; t++) {
      expect(rails.step(runs, units(t), t, far)).toEqual([]);
    }
    expect(asked).toBe(0);
    expect(rails.step(runs, units(START + 10), START + 10, near)).toHaveLength(
      7,
    );
  });

  it("comes into view where it is, without what it lost meanwhile", () => {
    const way = { ...run(FIRST), carUnitIds: Uint32Array.from(CARS) };
    const runs = new Map([[ENGINE, way]]);
    const [seen, unseen] = [new Rails(W), new Rails(W)];
    const step = (t: number, lost: readonly number[] = []) => {
      const all = seen.step(runs, units(t, lost), t);
      const some = unseen.step(
        runs,
        units(t, lost),
        t,
        t < START + 14 ? far : near,
      );
      return [all, some];
    };
    for (let t = START; t < START + 6; t++) step(t);
    // Its last car.
    const gone = new Map(units(START + 6));
    gone.set(2, { ...gone.get(2)!, isActive: false });
    seen.step(runs, gone, START + 6);
    unseen.step(runs, gone, START + 6, far);
    way.carUnitIds[0] = 0;
    let shown: Vehicle[][] = [];
    for (let t = START + 7; t < START + 16; t++) shown = step(t, [2]);
    const [all, some] = shown;
    expect(some.map(({ id }) => id)).toEqual([1, 7, 6, 5, 4, 3]);
    some.forEach((car, i) => {
      expect(apart(car, all[i])).toBeLessThan(1e-6);
      expect(car.vx).toBeCloseTo(all[i].vx);
    });
  });

  it("has its way ready, a few at a time", () => {
    const line = run(FIRST).line;
    let asked = 0;
    const runs = new Map(
      Array.from({ length: 100 }, (_, i) => {
        const lazy: TrainRun = {
          ...{ startTick: START, speed: 2, path: FIRST, carUnitIds: [] },
          stops: [FIRST.length],
          get line() {
            asked++;
            return line;
          },
        };
        return [i + 1, lazy];
      }),
    );
    const rails = new Rails(W);
    const units = new Map([...runs.keys()].map((id) => [id, alive(id)]));
    const all = new Scope();
    rails.prepare(runs, units, all);
    rails.prepare(runs, units, all);
    expect(asked).toBe(4);
    // None of those that are nowhere near.
    const elsewhere = new Scope();
    elsewhere.around({ minX: 1e4, minY: 1e4, maxX: 1e4, maxY: 1e4 });
    rails.prepare(runs, units, elsewhere);
    expect(asked).toBe(4);
    const drawn = [1, 2, 3].map((t) => {
      rails.step(runs, units, START + t);
      return [...runs.keys()].filter((id) => rails.drives(id)).length;
    });
    // Those that wait go from tile to tile meanwhile.
    expect(drawn).toEqual([44, 84, 100]);
  });

  it("is where it should be when it is seen from near again", () => {
    const runs = new Map([[ENGINE, run(FIRST)]]);
    const [seen, again] = [new Rails(W), new Rails(W)];
    for (let t = START; t < START + 6; t++) {
      seen.step(runs, units(t), t);
      again.step(runs, units(t), t);
    }
    again.clear();
    expect(again.drives(ENGINE)).toBe(false);
    for (let t = START + 6; t < START + 12; t++) seen.step(runs, units(t), t);
    const t = START + 12;
    const [one, two] = [seen, again].map((r) =>
      r.step(runs, units(t), t).map(({ x, y, vx, vy }) => [x, y, vx, vy]),
    );
    expect(two).toEqual(one);
  });
});
