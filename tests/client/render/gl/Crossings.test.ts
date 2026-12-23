/**
 * Level crossings: they shut for the trains that there are, and the cars wait
 * as people do.
 */

import { describe, expect, it } from "vitest";
import {
  laidRail,
  RailroadCache,
} from "../../../../src/client/render/frame/RailroadCache";
import { noRoomForSigns } from "../../../../src/client/render/gl/passes/PlacesPass";
import {
  type Crossing,
  Crossings,
  crossingsOf,
  signOf,
  type Tracks,
} from "../../../../src/client/render/gl/places/Crossings";
import {
  CELL,
  CELLS,
  Drivers,
  LEAD_IN,
} from "../../../../src/client/render/gl/places/Drivers";
import { picture } from "../../../../src/client/render/gl/places/PlaceAtlas";
import {
  Grade,
  type Road,
  type Span,
  SpanKind,
  type Thing,
} from "../../../../src/client/render/gl/places/Plan";
import { STYLES } from "../../../../src/client/render/gl/places/Styles";
import { WORKS } from "../../../../src/client/render/gl/places/Works";
import { Timetable } from "../../../../src/client/render/gl/units/Timetable";
import { ribbon } from "../../../../src/client/render/gl/utils/RailRibbon";
import type { UnitState } from "../../../../src/client/render/types";
import {
  type KnownWays,
  NO_WAYS,
  type TrainRun,
} from "../../../../src/client/view/MotionPlanResolver";

const W = 400;
const PX = 6;
const at = (x: number, y: number) => y * W + x;

/** A road through these places, tiles. */
function road(
  points: [number, number][],
  more: Partial<Span> = {},
  start = 0,
): Road {
  const spans: Span[] = [];
  const made: Road = { spans };
  let along = start;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i].map((v) => (v + 0.5) * PX);
    const [bx, by] = points[i + 1].map((v) => (v + 0.5) * PX);
    spans.push({
      ...{ kind: SpanKind.Road, ax, ay, bx, by, cutA: 0, cutB: 0, along },
      ...{ grade: Grade.Highway, wide: 7, material: 0, style: 0, left: false },
      ...{ busy: 12, seed: 77, least: 1, born: 0, gone: 0, road: made },
      ...more,
    });
    along += Math.hypot(bx - ax, by - ay);
  }
  return made;
}

const line = (y: number, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => at(from + i, y));

function tracks(path: number[]): Tracks {
  const xs = path.map((t) => t % W);
  const ys = path.map((t) => Math.floor(t / W));
  return {
    minX: Math.min(...xs) - 1,
    minY: Math.min(...ys) - 1,
    maxX: Math.max(...xs) + 1,
    maxY: Math.max(...ys) + 1,
    pieces: ribbon(laidRail(path, W)),
  };
}

function train(path: number[], startTick: number): TrainRun {
  const stops = [path.length];
  const cache = new RailroadCache(W, 300);
  return {
    ...{ startTick, speed: 2, path, carUnitIds: [2, 3, 4, 5, 6, 7], stops },
    line: cache.lineOf(path, stops),
  };
}

const DOWN = road([
  [150, 60],
  [150, 100],
  [150, 140],
]);

describe("where they are", () => {
  it("is where the road goes over the tracks", () => {
    const [c, ...rest] = crossingsOf(DOWN, [tracks(line(110, 100, 300))]);
    expect(rest).toEqual([]);
    expect(c.over).toHaveLength(1);
    expect(c.over[0].x).toBeCloseTo(150.5 * PX);
    expect(c.over[0].y).toBeCloseTo(110.5 * PX);
    expect(c.over[0].at).toBeCloseTo(50 * PX);
    // People stop short of the bed, a tile wide on either side, and look at
    // the tracks.
    const [one, other] = c.gates;
    expect(110.5 * PX - one.y).toBeGreaterThan(8);
    expect(110.5 * PX - one.y).toBeLessThan(12);
    expect(one.uy).toBeCloseTo(1);
    expect(other.uy).toBeCloseTo(-1);
    expect(other.y - 110.5 * PX).toBeCloseTo(110.5 * PX - one.y);
  });

  it("is one for tracks side by side, two for tracks apart", () => {
    const near = [110, 113].map((y) => tracks(line(y, 100, 300)));
    const [c, ...rest] = crossingsOf(DOWN, near);
    expect(rest).toEqual([]);
    expect(c.over).toHaveLength(2);
    expect(c.after - c.before).toBeGreaterThan(3 * PX + 16);
    const apart = [80, 113].map((y) => tracks(line(y, 100, 300)));
    expect(crossingsOf(DOWN, apart)).toHaveLength(2);
    // Two railroads on the same tiles are one pair of tracks.
    const same = [110, 110].map((y) => tracks(line(y, 100, 300)));
    expect(crossingsOf(DOWN, same)[0].over).toHaveLength(1);
  });

  it("is nowhere along the tracks, nor on a bridge", () => {
    const along = road([
      [120, 105],
      [180, 115],
    ]);
    const rails = [tracks(line(110, 100, 300))];
    expect(crossingsOf(along, rails)).toEqual([]);
    const bridge = road(
      [
        [150, 100],
        [150, 120],
      ],
      { kind: SpanKind.Bridge },
    );
    expect(crossingsOf(bridge, rails)).toEqual([]);
  });

  it("has no sign in the wall of a building", () => {
    const [c] = crossingsOf(DOWN, [tracks(line(110, 100, 300))]);
    const [north, south] = c.gates;
    // They keep to the right, and it stands beside them.
    const [x, y] = signOf(north);
    expect(x).toBeLessThan(north.x - 3.5);
    const hall = picture(WORKS.Factory.main(3, STYLES[0]));
    const [, , w, h] = hall.at;
    const stands = (left: number, bottom: number, more = {}) => {
      const [fx, fy] = hall.foot;
      const thing = { picture: hall, x: left + fx, y: bottom - h + fy };
      return [{ ...thing, ...more } as Thing];
    };
    const bare = (things: Thing[]) => [...noRoomForSigns([c], things)];
    expect(bare([])).toEqual([]);
    expect(bare(stands(x - w / 2, y + 8))).toEqual([north]);
    // Before it, beside it, or only a tree.
    expect(bare(stands(x - w / 2, y - 1))).toEqual([]);
    expect(bare(stands(x - w - 4, y + 8))).toEqual([]);
    expect(bare(stands(x - w / 2, y + 8, { wild: true }))).toEqual([]);
    expect(signOf(south)[0]).toBeGreaterThan(south.x + 3.5);
  });

  it("has no arm where the road ends beside the tracks", () => {
    const short = road([
      [150, 109],
      [150, 140],
    ]);
    const [c] = crossingsOf(short, [tracks(line(110, 100, 300))]);
    expect(c.before).toBeNaN();
    expect(c.gates).toHaveLength(1);
  });
});

/** A crossing with a train that leaves at tick 100, and all that goes on. */
function played(units = new Map([[1, { isActive: true } as UnitState]])) {
  const path = line(110, 40, 300);
  const run = train(path, 100);
  const crossings = new Crossings(W);
  crossings.look(DOWN.spans, new Map([[9, tracks(path)]]));
  const ways: KnownWays = { ...NO_WAYS, trains: new Map([[1, run]]) };
  const [c] = crossings.all;
  const times = new Timetable(run);
  return { crossings, c, times, ways, units };
}

/** Plays it at 60 pictures a second. */
function play(
  { crossings, ways, units }: ReturnType<typeof played>,
  from: number,
  to: number,
  each: (tick: number) => void,
) {
  let told = -1;
  for (let i = 0; from + i / 6 < to; i++) {
    const t = from + i / 6;
    if (Math.floor(t) !== told) {
      told = Math.floor(t);
      crossings.tick(units, ways, told, () => 16);
    }
    crossings.step(t / 10);
    each(t);
  }
}

describe("a train that comes", () => {
  it("finds it shut, and leaves it open", () => {
    const it_ = played();
    const { c, times } = it_;
    // The crossing is 110 tiles from where the train leaves.
    const there = times.when(110);
    const past = times.when(110 + 16);
    const low = new Map<number, number>();
    let shutAt = 0;
    let openAt = 0;
    play(it_, 90, 260, (t) => {
      if (c.shut && shutAt === 0) shutAt = t;
      if (!c.shut && shutAt > 0 && openAt === 0) openAt = t;
      low.set(Math.round(t * 6), c.low);
    });
    expect(there - shutAt).toBeGreaterThan(25);
    expect(there - shutAt).toBeLessThan(45);
    expect(openAt).toBeGreaterThan(past);
    expect(openAt - past).toBeLessThan(12);
    const lowAt = (t: number) => low.get(Math.round(t * 6));
    expect(lowAt(there - 5)).toBe(1);
    expect(lowAt(past)).toBe(1);
    expect(lowAt(openAt + 12)).toBe(0);
    // Its arms never leap.
    const all = [...low.values()];
    const steps = all.slice(1).map((v, i) => Math.abs(v - all[i]));
    expect(Math.max(...steps)).toBeLessThan(0.03);
  });

  it("is not waited for once it is called off", () => {
    const units = new Map([[1, { isActive: true } as UnitState]]);
    const it_ = played(units);
    const { c, times } = it_;
    const there = times.when(110);
    play(it_, 90, there - 20, () => {});
    expect(c.shut).toBe(true);
    units.delete(1);
    play(it_, there - 20, there - 5, () => {});
    expect(c.shut).toBe(false);
  });

  it("keeps the crossing as it is when the rails change elsewhere", () => {
    const it_ = played();
    const { crossings, times } = it_;
    play(it_, 90, times.when(110), () => {});
    const more = new Map([
      [9, tracks(line(110, 40, 300))],
      [10, tracks(line(70, 100, 200))],
    ]);
    crossings.look(DOWN.spans, more);
    const was = crossings.all.find(
      (c: Crossing) => Math.abs(c.over[0].at - 300) < 1,
    );
    expect(was).toMatchObject({ shut: true, low: 1 });
  });
});

const RATE = 1 / 60;

describe("cars", () => {
  const open = [{ at: 240, shut: false }];
  const shut = [{ at: 240, shut: true }];

  it("are the same as anywhere else while nothing holds them up", () => {
    const some = new Drivers(DOWN);
    for (let i = 0; i <= 3600; i++) some.step(500 + i * RATE, open, open);
    const others = new Drivers(DOWN);
    others.step(500 + 3600 * RATE, open, open);
    for (const way of [1, -1] as const) {
      expect(some.fronts(way).length).toBeGreaterThan(3);
      some.fronts(way).forEach((x, i) => {
        expect(x).toBeCloseTo(others.fronts(way)[i], 2);
      });
    }
  });

  it("wait in a queue, never on the tracks, and catch up", () => {
    const some = new Drivers(DOWN);
    let before = new Map<number, number>();
    let speeds = new Map<number, number>();
    let waited = 0;
    let jerk = 0;
    const cars = (some as unknown as { sides: { cars: { n: number }[] }[] })
      .sides[0].cars as { n: number; x: number; size: number }[];
    for (let i = 0; i <= 3000; i++) {
      const t = i * RATE;
      const closed = t > 5 && t < 17;
      some.step(700 + t, closed ? shut : open, open);
      const now = new Map(cars.map((c) => [c.n, c.x]));
      const goes = new Map<number, number>();
      for (const [n, x] of now) {
        const was = before.get(n);
        if (was === undefined) continue;
        expect(x).toBeGreaterThanOrEqual(was);
        // Those who saw it in time.
        if (closed && t > 6) expect(was <= 240.1 && x > 240.1).toBe(false);
        goes.set(n, (x - was) / RATE);
        const v = speeds.get(n);
        if (v !== undefined) {
          jerk = Math.max(jerk, Math.abs(goes.get(n)! - v));
        }
        if (goes.get(n) === 0) waited++;
      }
      cars.slice(1).forEach((c, k) => {
        expect(cars[k].x - cars[k].size - c.x).toBeGreaterThan(2);
      });
      before = now;
      speeds = goes;
    }
    expect(waited).toBeGreaterThan(300);
    // Highway cars do 15 pixels a second: they brake and pull away.
    expect(jerk).toBeLessThan(2.5);
    const others = new Drivers(DOWN);
    others.step(700 + 3000 * RATE, open, open);
    some.fronts(1).forEach((x, i) => {
      expect(x).toBeCloseTo(others.fronts(1)[i], 1);
    });
  });

  it("are written down one to a cell", () => {
    const some = new Drivers(DOWN);
    for (let i = 0; i < 900; i++) some.step(300 + i * RATE, shut, shut);
    const out = new Float32Array(4 * CELLS).fill(9);
    some.write(out, 2 * CELLS);
    [1, -1].forEach((way, side) => {
      const row = out.slice((2 + side) * CELLS, (3 + side) * CELLS);
      const read = [...row.entries()]
        .filter(([k, v]) => k > 0 && v > 0)
        .map(([k, v]) => row[0] + (k - LEAD_IN) * CELL + ((v - 1) % 8));
      const fronts = some.fronts(way as 1 | -1).reverse();
      expect(read).toHaveLength(fronts.length);
      read.forEach((x, i) => expect(x).toBeCloseTo(fronts[i], 2));
    });
  });
});
