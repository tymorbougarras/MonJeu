/**
 * What UnitPass sends to the graphics card for each unit: which picture, which
 * state, and how it glides from where it shows (Glide.ts).
 *
 * The pass is exercised through its prototype with stubbed GL calls: the real
 * updateUnits runs, only the buffer uploads are swallowed.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  outOfService,
  UnitPass,
} from "../../../../src/client/render/gl/passes/UnitPass";
import {
  type Wake,
  WakePower,
} from "../../../../src/client/render/gl/passes/WakePass";
import { createRenderSettings } from "../../../../src/client/render/gl/RenderSettings";
import { Courses } from "../../../../src/client/render/gl/units/Courses";
import {
  Flights,
  type Flying,
} from "../../../../src/client/render/gl/units/Flights";
import { Fades } from "../../../../src/client/render/gl/units/Glide";
import { Rails } from "../../../../src/client/render/gl/units/Rails";
import { Scope } from "../../../../src/client/render/gl/units/Scope";
import { TickClock } from "../../../../src/client/render/gl/units/TickClock";
import { UNIT_LOOKS } from "../../../../src/client/render/gl/units/UnitLooks";
import { displayDpr } from "../../../../src/client/render/gl/utils/Dpr";
import { TrainType, type UnitState } from "../../../../src/client/render/types";

const W = 100;
const HULL = 6000;
const COLUMNS = Object.keys(UNIT_LOOKS);
const at = (x: number, y: number) => y * W + x;

function unit(unitType: string, more: Partial<UnitState> = {}): UnitState {
  return {
    id: 1,
    unitType,
    ownerID: 7,
    pos: at(10, 20),
    lastPos: at(9, 20),
    isActive: true,
    targetable: true,
    waitTicks: 0,
    retreating: false,
    health: null,
    targetUnitId: null,
    targetTile: null,
    trainType: null,
    loaded: null,
    conversionEnd: null,
    ...more,
  } as UnitState;
}

function buffer() {
  const float32 = new Float32Array(600);
  return {
    float32,
    uint8: new Uint8Array(float32.buffer),
    buffer: {},
    ensureCapacity: vi.fn(),
  };
}

interface Sent {
  type: string;
  flags: number;
  x: number;
  y: number;
  lastX: number;
  lastY: number;
  /** How much of it shows as the tick comes, and at its end. */
  there: [number, number];
  /** What tells it from the others. */
  own: number;
}

/** What a tick with these units sends, ground units then missiles. */
function send(units: UnitState[], friends: number[] = []): Sent[] {
  return play(units, friends).sent;
}

/**
 * The same, with the wakes, after `ticks` ticks at `zoom` pixels a tile, or as
 * it says for each tick: each unit keeps the step it makes, and ends where it
 * is said to be.
 */
function play(
  units: UnitState[],
  friends: number[] = [],
  ticks = 1,
  zoom: number | ((tick: number) => number) = 6,
): { sent: Sent[]; wakes: Wake[] } {
  const wakes = vi.fn<(w: readonly Wake[]) => void>();
  const ground = buffer();
  const missile = buffer();
  const planes: Sent[] = [];
  const pass = Object.create(UnitPass.prototype) as UnitPass;
  const inner = {
    gl: { ARRAY_BUFFER: 0, bindBuffer: vi.fn(), bufferSubData: vi.fn() },
    courses: new Courses(W),
    rails: new Rails(W),
    trainsNow: [],
    trains: { begin: vi.fn(), add: vi.fn(), end: vi.fn() },
    flights: new Flights(W, {
      runways: () => [],
      courseOf: () => undefined,
      deck: 20,
    }),
    planesNow: [],
    partly: new Map(),
    wasPartly: new Map(),
    near: true,
    trainsTo: 0,
    planned: null,
    scope: new Scope(),
    view: null,
    mapW: W,
    // Seen from near, they are another pass's.
    planes: {
      begin: () => (planes.length = 0),
      add: ({ type }: Flying) => planes.push({ type } as Sent),
      end: vi.fn(),
    },
    typeToAtlasCol: new Map(COLUMNS.map((t, i) => [t, i])),
    groundBuf: ground,
    missileBuf: missile,
    structures: new Map(),
    friendlyOwners: new Set(friends),
    localPlayerID: 1,
    carrierHull: HULL,
    config: {
      unitInfo: () => ({ maxHealth: HULL }),
      warshipVeterancyHealthBonus: () => 0,
    },
    lastGameTick: -1,
    // Each tick drawn to its end before the next.
    clock: {
      tick: () => ({
        ...{ from: 0, place: [0, 0, 1, 0], speed: [0, 0, 0, 1], part: 1 },
      }),
    },
    fades: new Fades(),
    groundCount: 0,
    missileCount: 0,
    settings: createRenderSettings(),
    wakePower: new WakePower(),
    wakes: { set: wakes },
    guests: [],
  };
  Object.assign(pass, inner);
  for (let t = 0; t < ticks; t++) {
    pass.setZoom((typeof zoom === "number" ? zoom : zoom(t)) * displayDpr());
    const back = (u: UnitState) => (ticks - 1 - t) * (u.pos - u.lastPos);
    pass.updateUnits(
      new Map(
        units.map((u, i) => [
          i,
          { ...u, id: i, pos: u.pos - back(u), lastPos: u.lastPos - back(u) },
        ]),
      ),
      50 + t,
    );
  }
  const counts = pass as unknown as {
    groundCount: number;
    missileCount: number;
  };
  const read = (b: typeof ground, n: number) =>
    Array.from({ length: n }, (_, i) => ({
      type: COLUMNS[b.uint8[i * 64 + 60]],
      flags: b.uint8[i * 64 + 61],
      x: b.float32[i * 16],
      y: b.float32[i * 16 + 1],
      lastX: b.float32[i * 16 + 4],
      lastY: b.float32[i * 16 + 5],
      there: [b.float32[i * 16 + 13], b.float32[i * 16 + 14]] as [
        number,
        number,
      ],
      own: b.uint8[i * 64 + 62],
    }));
  return {
    sent: [
      ...read(ground, counts.groundCount),
      ...read(missile, counts.missileCount),
      ...planes,
    ],
    wakes: [...wakes.mock.lastCall![0]],
  };
}

afterEach(() => vi.restoreAllMocks());

describe("UnitPass", () => {
  it("sends where a unit is and where it was", () => {
    const [ship] = send([unit("Warship")]);
    const there = { lastX: 9, lastY: 20, y: 20, there: [1, 1] };
    expect(ship).toMatchObject({ type: "Warship", flags: 0, ...there });
    // Heavy, it is still gathering way.
    expect(ship.x).toBeGreaterThan(9);
    expect(ship.x).toBeLessThan(9.5);
    // What homes in on something is off at once.
    const [shell] = send([unit("Shell")]);
    expect(shell).toMatchObject({ x: 10, lastX: 9 });
  });

  it("doesn't glide a unit that jumped across the map", () => {
    const [sent] = send([unit("Warship", { lastPos: at(95, 60) })]);
    expect([sent.lastX, sent.lastY]).toEqual([10, 20]);
  });

  it("shows a submerged submarine to its owner and allies only", () => {
    const sub = unit("Submarine", { targetable: false });
    expect(send([sub])).toEqual([]);
    expect(send([sub], [7])).toHaveLength(1);
    expect(send([{ ...sub, ownerID: 1 }])).toHaveLength(1);
    expect(send([{ ...sub, targetable: true }])).toHaveLength(1);
  });

  it("hides a bomber in its hangar, from everyone", () => {
    const bomber = unit("Bomber", { targetable: false, ownerID: 1 });
    expect(send([bomber])).toEqual([]);
    expect(send([{ ...bomber, targetable: true }])).toHaveLength(1);
  });

  it("draws a cruise missile in flight, not a bomber's load", () => {
    const missile = unit("Cruise Missile", { targetTile: at(40, 40) });
    expect(send([missile])).toHaveLength(1);
    expect(send([{ ...missile, targetTile: missile.pos }])).toEqual([]);
  });

  it("tells a carrier out of service from one that works", () => {
    const flags = (more: Partial<UnitState>) =>
      send([
        unit("Aircraft Carrier", { health: HULL, veterancy: 0, ...more }),
      ])[0].flags & 15;
    const works = flags({});
    expect(flags({ health: HULL * 0.6 })).toBe(works);
    for (const more of [
      { health: HULL * 0.4 },
      { retreating: true },
      { conversionEnd: 60 },
    ]) {
      expect(flags(more)).not.toBe(works);
    }
    expect(outOfService(unit("x", { conversionEnd: 40 }), HULL, 50)).toBe(
      false,
    );
  });

  it("scars a hurt ship, each in its own places, whatever it is doing", () => {
    const sent = (more: Partial<UnitState>) =>
      send([unit("Warship", { health: HULL, veterancy: 0, ...more })])[0].flags;
    expect(sent({}) >> 4).toBe(0);
    const wear = (flags: number) => (flags >> 4) & 3;
    expect(wear(sent({ health: HULL * 0.7 }))).toBe(1);
    expect(wear(sent({ health: HULL * 0.4 }))).toBe(2);
    expect(wear(sent({ health: HULL * 0.1 }))).toBe(3);
    const hurt = { health: HULL * 0.1 };
    const side = [1, 2].map((id) =>
      unit("Warship", { ...hurt, veterancy: 0, id }),
    );
    const [one, other] = send(side).map((s) => s.own);
    expect(one).not.toBe(other);
    expect(sent({ ...hurt, retreating: true }) & 15).toBe(
      sent({ retreating: true }) & 15,
    );
  });

  it("puts a shell on its last tile too", () => {
    const sent = send([unit("Shell")]);
    expect(sent.map((s) => s.x)).toEqual([10, 9]);
  });
});

describe("planes and trains", () => {
  const all = [
    unit("Cargo Plane"),
    unit("Train", { trainType: TrainType.Engine }),
    unit("Train", { trainType: TrainType.Carriage }),
  ];
  const seen = (zoom: number | ((tick: number) => number), ticks = 3) =>
    play(all, [], ticks, zoom).sent.map((s) => [s.type, s.x]);

  it("go from tile to tile like the rest when seen from afar", () => {
    const far = seen(0.8);
    expect(far.map(([type]) => type)).toEqual([
      ...["TrainEngine", "TrainCarriage", "Cargo Plane"],
    ]);
    for (const [, x] of far) {
      expect(x).toBeGreaterThan(8);
      expect(x).toBeLessThanOrEqual(10);
    }
    expect(seen(6)).toContainEqual(["Cargo Plane", undefined]);
  });

  it("are there once, whichever way they were seen before", () => {
    for (const zoom of [
      (t: number) => (t < 2 ? 0.8 : 6),
      (t: number) => (t < 2 ? 6 : 0.8),
    ]) {
      const types = seen(zoom).map(([type]) => type);
      expect(types.filter((t) => t === "Cargo Plane")).toHaveLength(1);
      expect(types).toHaveLength(3);
    }
  });
});

describe("wakes", () => {
  const wakes = (u: UnitState, zoom = 6) => play([u], [], 10, zoom).wakes;

  it("follow ships under way, and grow with their speed", () => {
    // None before it has gathered way.
    expect(play([unit("Warship")]).wakes).toEqual([]);
    const [first] = play([unit("Warship")], [], 5).wakes;
    const [later] = wakes(unit("Warship"));
    const { course, path } = later;
    expect(course.y).toBeCloseTo(20);
    expect(course.x).toBeGreaterThan(course.lastX);
    // Along the way it came, the latest first.
    expect(path.length).toBeGreaterThan(0);
    expect(path[0]).toBeLessThanOrEqual(course.x);
    expect(later.to).toBeGreaterThan(first.to);
    expect(first.to).toBeGreaterThan(first.from);
    expect(later.to).toBeLessThanOrEqual(1);
    expect(wakes(unit("Warship", { lastPos: at(10, 20) }))).toEqual([]);
    expect(wakes(unit("Bomber"))).toEqual([]);
  });

  it("don't give a submerged submarine away", () => {
    expect(wakes(unit("Submarine"))).toHaveLength(1);
    expect(wakes(unit("Submarine", { targetable: false }))).toEqual([]);
  });

  it("are left out from afar", () => {
    expect(wakes(unit("Trade Ship"), 0.8)).toEqual([]);
    // It wears a medal there.
    expect(wakes(unit("Warship"), 1.2)).toEqual([]);
  });
});

describe("the time of the game", () => {
  it("runs evenly though its ticks don't, and stops with it", () => {
    vi.useFakeTimers();
    const clock = new TickClock(100);
    const pass = Object.assign(Object.create(UnitPass.prototype), {
      lastGameTick: -1,
      clock,
    }) as Pick<UnitPass, "gameTime"> & { lastGameTick: number };
    const seen: number[] = [];
    const show = (ms: number) => {
      for (let t = 0; t < ms; t += 10) {
        vi.advanceTimersByTime(10);
        seen.push(pass.gameTime());
      }
    };
    [100, 60, 140, 100, 70, 150, 90, 50, 130, 110].forEach((ms, tick) => {
      pass.lastGameTick = tick;
      clock.tick(performance.now());
      show(ms);
    });
    const steps = seen.slice(20).map((t, i) => t - seen[i + 19]);
    // A tenth of a tick each.
    expect(Math.min(...steps)).toBeGreaterThan(0.05);
    expect(Math.max(...steps)).toBeLessThan(0.16);
    // Never far from the tick that it is.
    expect(Math.abs(seen[seen.length - 1] - 10)).toBeLessThan(0.6);
    // Paused: it comes to rest.
    show(5000);
    const rests = seen[seen.length - 1];
    show(100);
    expect(seen[seen.length - 1] - rests).toBeLessThan(0.001);
    vi.useRealTimers();
  });
});
