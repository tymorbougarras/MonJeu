/** Planes as they are drawn: they roll, climb, turn in curves and land. */

import { writeFileSync } from "fs";
import { describe, expect, it } from "vitest";
import {
  type Course,
  shortWay,
} from "../../../../src/client/render/gl/units/Courses";
import {
  curveTo,
  type Pose,
  poseAt,
} from "../../../../src/client/render/gl/units/Curve";
import {
  Flights,
  type Flying,
  type Strip,
  type Touch,
} from "../../../../src/client/render/gl/units/Flights";
import type { Handover } from "../../../../src/client/render/gl/units/Glide";
import type { UnitState } from "../../../../src/client/render/types";

const W = 1000;
/** Each tick drawn to its end before the next. */
const EVEN: Handover = {
  ...{ from: 0, place: [0, 0, 1, 0], speed: [0, 0, 0, 1], part: 1 },
};
const at = (x: number, y: number) => Math.round(y) * W + Math.round(x);

const unit = (id: number, unitType: string, more: Partial<UnitState>) =>
  ({
    ...{ id, unitType, ownerID: 3, isActive: true, targetable: true },
    ...{ waitTicks: 0, targetTile: null, targetUnitId: null },
    ...more,
  }) as UnitState;

const airport = (id: number, x: number, y: number) =>
  unit(id, "Airport", { pos: at(x, y), lastPos: at(x, y) });

const strip = (x: number, y: number, a: number, long = 14): Strip => {
  const [ux, uy] = [(Math.cos(a) * long) / 2, (Math.sin(a) * long) / 2];
  return { x0: x - ux, y0: y - uy, x1: x + ux, y1: y + uy };
};

/** A plane at the end of a tick. */
type Shown = Omit<Flying, "height" | "bank"> & {
  height: number;
  bank: number;
};

/** The game's own planes: straight there, `speed` tiles a tick. */
class Game {
  readonly units = new Map<number, UnitState>();
  readonly strips = new Map<number, Strip[]>();
  /** Where carriers are drawn. */
  readonly decks = new Map<number, Course>();
  readonly flights = new Flights(W, {
    runways: (id) => this.strips.get(id) ?? [],
    courseOf: (id) => this.decks.get(id),
    deck: 20,
  });
  tick = 0;
  seen: Shown[] = [];
  touches: Touch[] = [];
  private readonly places = new Map<number, { x: number; y: number }>();

  add(u: UnitState): UnitState {
    this.units.set(u.id, u);
    return u;
  }

  /** Moves a plane; true once it is there. */
  go(u: UnitState, tx: number, ty: number, speed: number): boolean {
    const p = this.places.get(u.id) ?? {
      x: u.pos % W,
      y: Math.floor(u.pos / W),
    };
    this.places.set(u.id, p);
    const d = Math.hypot(tx - p.x, ty - p.y);
    const k = d <= speed ? 1 : speed / d;
    p.x += (tx - p.x) * k;
    p.y += (ty - p.y) * k;
    u.lastPos = u.pos;
    u.pos = at(p.x, p.y);
    return k === 1;
  }

  draw(): Shown[] {
    const flying = this.flights.step(this.units, ++this.tick);
    this.flights.glide(flying, EVEN);
    this.seen = flying.map((f) => ({
      ...f,
      height: f.height.to,
      bank: f.bank.to,
    }));
    this.touches.push(...this.flights.touching);
    return this.seen;
  }
}

/** A cargo plane from one airport to another, tick by tick. */
function trade(from: [number, number], to: [number, number], angle = 0.6) {
  const g = new Game();
  g.add(airport(1, ...from));
  g.add(airport(2, ...to));
  g.strips.set(1, [strip(from[0] + 2, from[1] - 3, angle)]);
  g.strips.set(2, [strip(to[0] - 3, to[1] + 2, angle + 1)]);
  const u = g.add(
    unit(9, "Cargo Plane", {
      pos: at(...from),
      lastPos: at(...from),
      targetUnitId: 2,
    }),
  );
  const way: Shown[] = [];
  g.draw();
  way.push(...g.seen);
  let arrived = 0;
  for (let k = 0; k < 400; k++) {
    if (arrived === 0 && g.go(u, ...to, 2)) {
      arrived = g.tick + 1;
      g.units.delete(9);
    }
    way.push(...g.draw());
    if (g.seen.length === 0) break;
  }
  return { g, way, arrived };
}

const step = (a: Pose, b: Pose) => Math.hypot(b.x - a.x, b.y - a.y);

describe("a curve", () => {
  it("gets there, at that heading, without an angle", () => {
    let seed = 7;
    const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 200; i++) {
      const pose = () => ({
        x: dice() * 80,
        y: dice() * 80,
        heading: dice() * 12 - 6,
      });
      const [a, b] = [pose(), pose()];
      const c = curveTo(a, b, 6);
      const end = poseAt(c, c.long);
      expect(step(end, b)).toBeLessThan(1e-3);
      expect(Math.abs(shortWay(end.heading - b.heading))).toBeLessThan(1e-3);
      for (let s = 0; s < c.long; s += 0.5) {
        const [p, q] = [poseAt(c, s), poseAt(c, s + 0.5)];
        expect(step(p, q)).toBeLessThan(0.501);
        expect(step(p, q)).toBeGreaterThan(0.49);
        const turned = Math.abs(shortWay(q.heading - p.heading));
        expect(turned).toBeLessThan(0.5 / 6 + 1e-6);
      }
    }
  });
});

describe("a cargo plane", () => {
  const { g, way, arrived } = trade([100, 100], [240, 170]);

  it("rolls down the runway, and rolls out on the other one", () => {
    const runway = g.strips.get(1)![0];
    const off = (p: Pose, s: Strip) => {
      const long = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
      const across =
        (p.x - s.x0) * (s.y1 - s.y0) - (p.y - s.y0) * (s.x1 - s.x0);
      return Math.abs(across / long);
    };
    const ground = way.filter((f) => f.height === 0);
    expect(ground.length).toBeGreaterThan(8);
    for (const p of ground) {
      const near = step(p, way[0]) < 20 ? runway : g.strips.get(2)![0];
      expect(off(p, near)).toBeLessThan(0.05);
    }
    expect(g.touches).toHaveLength(1);
    expect(off(g.touches[0], g.strips.get(2)![0])).toBeLessThan(0.05);
  });

  it("turns in curves, and leans into them", () => {
    for (let i = 1; i < way.length; i++) {
      const by = shortWay(way[i].heading - way[i - 1].heading);
      expect(Math.abs(by)).toBeLessThan(0.26);
      if (Math.abs(by) > 0.15 && Math.abs(way[i].bank) > 0.6) {
        expect(Math.sign(way[i].bank)).toBe(Math.sign(by));
      }
      expect(step(way[i - 1], way[i])).toBeLessThan(3);
    }
    expect(Math.max(...way.map((f) => Math.abs(f.bank)))).toBeGreaterThan(0.6);
  });

  it("lands about when the game has it arrive", () => {
    const down = way.findIndex((f, i) => i > 30 && f.height === 0) + 1;
    expect(Math.abs(down - arrived)).toBeLessThan(8);
  });

  it("does so in every direction, near and far", () => {
    const lines: string[] = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const far = 40 + (i % 4) * 40;
      const x = 200 + (i % 4) * 330 * 0.6;
      const y = 200 + Math.floor(i / 4) * 200;
      const t = trade([x, y], [x + Math.cos(a) * far, y + Math.sin(a) * far]);
      for (let k = 1; k < t.way.length; k++) {
        const by = shortWay(t.way[k].heading - t.way[k - 1].heading);
        expect(Math.abs(by)).toBeLessThan(0.5);
        expect(step(t.way[k - 1], t.way[k])).toBeLessThan(3);
      }
      const down = t.way.findIndex((f, n) => n > 12 && f.height === 0) + 1;
      expect(down - t.arrived).toBeLessThan(16);
      if (process.env.DRAW) {
        lines.push(
          JSON.stringify([
            t.arrived,
            down,
            t.way,
            [...t.g.strips.values()].flat(),
          ]),
        );
      }
    }
    if (process.env.DRAW) writeFileSync(process.env.DRAW, lines.join("\n"));
  });

  it("is put on the runway once somebody looks at the airport", () => {
    const g = new Game();
    g.add(airport(1, 100, 100));
    g.add(airport(2, 180, 100));
    const u = g.add(
      unit(9, "Cargo Plane", {
        pos: at(100, 100),
        lastPos: at(100, 100),
        targetUnitId: 2,
      }),
    );
    const runway = strip(98, 95, 0);
    const other = strip(183, 104, 0);
    g.draw();
    g.strips.set(1, [runway]);
    expect(g.draw()[0].y).toBeCloseTo(95);
    while (!g.go(u, 180, 100, 2)) g.draw();
    g.units.delete(9);
    while (g.draw()[0].height > 0);
    g.strips.set(2, [other]);
    expect(g.draw()[0].y).toBeCloseTo(104);
    while (g.draw().length > 0) expect(g.seen[0].y).toBeCloseTo(104);
  });

  it("goes round to a runway it sees on its way", () => {
    const g = new Game();
    g.add(airport(1, 100, 100));
    g.add(airport(2, 200, 100));
    const u = g.add(
      unit(9, "Cargo Plane", {
        pos: at(100, 100),
        lastPos: at(100, 100),
        targetUnitId: 2,
      }),
    );
    for (let i = 0; i < 40; i++) {
      g.go(u, 200, 100, 2);
      g.draw();
    }
    g.strips.set(2, [strip(203, 96, Math.PI / 2)]);
    let last = g.seen[0];
    while (!g.go(u, 200, 100, 2)) {
      const [f] = g.draw();
      expect(Math.abs(shortWay(f.heading - last.heading))).toBeLessThan(0.6);
      last = f;
    }
    g.units.delete(9);
    while (g.draw().length > 0) last = g.seen[0];
    expect(last.x).toBeCloseTo(203);
  });
});

describe("a bomber", () => {
  it("goes to its target, comes back and lands", () => {
    const g = new Game();
    g.add(airport(1, 100, 100));
    g.strips.set(1, [strip(102, 96, 0.3)]);
    const u = g.add(
      unit(5, "Bomber", {
        pos: at(100, 100),
        lastPos: at(100, 100),
        targetTile: at(160, 60),
        targetUnitId: 1,
      }),
    );
    let nearest = 99;
    let last = g.draw()[0];
    const fly = () => {
      const [f] = g.draw();
      expect(Math.abs(shortWay(f.heading - last.heading))).toBeLessThan(0.5);
      expect(step(last, f)).toBeLessThan(3.1);
      last = f;
      nearest = Math.min(nearest, Math.hypot(f.x - 160, f.y - 60));
    };
    while (!g.go(u, 160, 60, 2)) fly();
    u.targetTile = null;
    expect(nearest).toBeLessThan(6);
    while (!g.go(u, 100, 100, 2)) fly();
    // The game has it in its hangar: it still has to roll out.
    u.targetable = false;
    expect(g.draw()).toHaveLength(1);
    for (let i = 0; i < 40; i++) g.draw();
    expect(g.seen).toHaveLength(0);
    expect(g.touches).toHaveLength(1);
  });

  it("is gone at once when it is shot down", () => {
    const g = new Game();
    g.add(airport(1, 100, 100));
    const u = g.add(
      unit(5, "Bomber", {
        ...{ pos: at(100, 100), lastPos: at(100, 100) },
        ...{ targetTile: at(160, 60), targetUnitId: 1 },
      }),
    );
    for (let i = 0; i < 9; i++) {
      g.go(u, 160, 60, 2);
      g.draw();
    }
    g.units.delete(5);
    expect(g.draw()).toHaveLength(0);
  });
});

describe("a bomber on its way back to a carrier", () => {
  /** The carrier sails half a tile a tick, and turns all the while. */
  function comesBack(turn: number, far = 90, knownFrom = 0) {
    const g = new Game();
    const place = { x: 500, y: 500, heading: 0.4 };
    const carrier = g.add(
      unit(1, "Aircraft Carrier", { pos: at(500, 500), lastPos: at(500, 500) }),
    );
    let ticks = 0;
    const sail = () => {
      const { x, y } = place;
      place.heading += turn;
      place.x += Math.cos(place.heading) * 0.5;
      place.y += Math.sin(place.heading) * 0.5;
      const [vx, vy] = [place.x - x, place.y - y];
      carrier.lastPos = carrier.pos;
      carrier.pos = at(place.x, place.y);
      // It is where it was drawn at the last tick that the planes are told.
      if (ticks++ < knownFrom) return;
      g.decks.set(1, { x, y, vx, vy, heading: place.heading, turn } as Course);
    };
    sail();
    const u = g.add(
      unit(5, "Bomber", {
        ...{ pos: at(500 + far, 460), lastPos: at(500 + far + 2, 459) },
        targetUnitId: 1,
      }),
    );
    /** The plane, and where it is on the deck. */
    const next = () => {
      const [f] = g.draw();
      const [dx, dy] = f ? [f.x - place.x, f.y - place.y] : [0, 0];
      const [cos, sin] = [Math.cos(place.heading), Math.sin(place.heading)];
      sail();
      return (
        f && { ...f, along: dx * cos + dy * sin, off: dy * cos - dx * sin }
      );
    };
    /** Until the game has it there. */
    const fly = () => {
      const way = [next()!];
      while (!g.go(u, place.x, place.y, 2)) way.push(next()!);
      u.targetable = false;
      return way;
    };
    return { g, u, next, fly };
  }
  const smooth = (way: readonly Shown[]) => {
    for (let i = 1; i < way.length; i++) {
      expect(step(way[i - 1], way[i])).toBeLessThan(3.4);
      const turns = shortWay(way[i].heading - way[i - 1].heading);
      expect(Math.abs(turns)).toBeLessThan(0.6);
    }
  };

  it.each([0, 0.01, -0.02])("lands on its deck as it turns by %f", (turn) => {
    const { fly, next, g } = comesBack(turn);
    const way = fly();
    for (let f = next(); f; f = next()) way.push(f);
    smooth(way);
    expect(g.touches).toHaveLength(1);
    const lands = way.findIndex((f) => f.height === 0);
    expect(lands).toBeGreaterThan(20);
    for (const f of way.slice(lands)) {
      expect(Math.abs(f.off)).toBeLessThan(0.7);
      expect(Math.abs(f.along)).toBeLessThan(10);
    }
  });

  it.each([8, 14, 25, 60])("comes into view with it, %d tiles off", (far) => {
    const { fly, next } = comesBack(0.01, far, 2);
    const way = fly();
    for (let f = next(); f; f = next()) way.push(f);
    for (const f of way) {
      expect(Math.hypot(f.along, f.off)).toBeLessThan(far + 60);
    }
    const last = way[way.length - 1];
    expect(Math.abs(last.off)).toBeLessThan(0.7);
  });

  it("stays where the deck was when that is sunk, or goes down with it", () => {
    for (const goesDown of [false, true]) {
      const { fly, next, g, u } = comesBack(0.01);
      const way = fly();
      way.push(next()!, next()!);
      g.decks.delete(1);
      g.units.delete(1);
      const { decks } = g;
      decks.set = () => decks;
      if (goesDown) g.units.delete(u.id);
      const after = next();
      if (goesDown) expect(after).toBeUndefined();
      else expect(step(way[way.length - 1], after!)).toBeLessThan(2);
    }
  });
});

describe("a fighter", () => {
  it("follows the game closely, without its angles", () => {
    const g = new Game();
    const u = g.add(
      unit(7, "Fighter Jet", { pos: at(100, 100), lastPos: at(98, 100) }),
    );
    g.draw();
    let last = g.seen[0];
    const off: number[] = [];
    const corners = [
      [130, 100],
      [130, 130],
      [100, 130],
      [140, 110],
    ];
    for (const [x, y] of corners) {
      for (let there = false; !there;) {
        there = g.go(u, x, y, 2.5);
        const [f] = g.draw();
        off.push(Math.hypot(f.x - (u.pos % W), f.y - u.pos / W));
        const by = Math.abs(shortWay(f.heading - last.heading));
        expect(by).toBeLessThan(0.56);
        last = f;
      }
    }
    // Wide of it after it has turned back on itself, as planes do.
    expect(Math.max(...off)).toBeLessThan(16);
    expect(off.reduce((a, b) => a + b) / off.length).toBeLessThan(7.5);
  });
});
