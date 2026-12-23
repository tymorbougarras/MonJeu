/**
 * What UnitPass sends to the graphics card for each unit: which picture, which
 * state, and where it was a tick ago so that the shader glides it along.
 *
 * The pass is exercised through its prototype with stubbed GL calls: the real
 * updateUnits runs, only the buffer uploads are swallowed.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  outOfService,
  tickProgress,
  UnitPass,
} from "../../../../src/client/render/gl/passes/UnitPass";
import {
  type Wake,
  WakePower,
} from "../../../../src/client/render/gl/passes/WakePass";
import { createRenderSettings } from "../../../../src/client/render/gl/RenderSettings";
import { Courses } from "../../../../src/client/render/gl/units/Courses";
import { UNIT_LOOKS } from "../../../../src/client/render/gl/units/UnitLooks";
import { displayDpr } from "../../../../src/client/render/gl/utils/Dpr";
import type { UnitState } from "../../../../src/client/render/types";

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
}

/** What a tick with these units sends, ground units then missiles. */
function send(units: UnitState[], friends: number[] = []): Sent[] {
  return play(units, friends).sent;
}

/**
 * The same, with the wakes, after `ticks` ticks at `zoom` pixels a tile: each
 * unit keeps the step it makes, and ends where it is said to be.
 */
function play(
  units: UnitState[],
  friends: number[] = [],
  ticks = 1,
  zoom = 6,
): { sent: Sent[]; wakes: Wake[] } {
  const wakes = vi.fn<(w: readonly Wake[]) => void>();
  const ground = buffer();
  const missile = buffer();
  const pass = Object.create(UnitPass.prototype) as UnitPass;
  const inner = {
    gl: { ARRAY_BUFFER: 0, bindBuffer: vi.fn(), bufferSubData: vi.fn() },
    courses: new Courses(W),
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
    lastUnitsUpdateMs: 0,
    tickIntervalMs: 100,
    groundCount: 0,
    missileCount: 0,
    zoom: zoom * displayDpr(),
    settings: createRenderSettings(),
    wakePower: new WakePower(),
    wakes: { set: wakes },
    guests: [],
  };
  Object.assign(pass, inner);
  for (let t = 0; t < ticks; t++) {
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
      type: COLUMNS[b.uint8[i * 24 + 12]],
      flags: b.uint8[i * 24 + 13],
      x: b.float32[i * 6],
      y: b.float32[i * 6 + 1],
      lastX: b.float32[i * 6 + 4],
      lastY: b.float32[i * 6 + 5],
    }));
  return {
    sent: [
      ...read(ground, counts.groundCount),
      ...read(missile, counts.missileCount),
    ],
    wakes: [...wakes.mock.lastCall![0]],
  };
}

afterEach(() => vi.restoreAllMocks());

describe("UnitPass", () => {
  it("sends where a unit is and where it was", () => {
    const [ship] = send([unit("Warship")]);
    expect(ship).toMatchObject({ type: "Warship", flags: 0, y: 20, lastX: 9 });
    // Heavy, it is still gathering way.
    expect(ship.x).toBeGreaterThan(9);
    expect(ship.x).toBeLessThan(9.5);
    // What flies straight goes from tile to tile.
    expect(send([unit("Atom Bomb")])[0]).toMatchObject({ x: 10, lastX: 9 });
  });

  it("doesn't glide a unit that jumped across the map", () => {
    const [sent] = send([unit("Fighter Jet", { lastPos: at(95, 60) })]);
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
    const [one, other] = send(side).map((s) => s.flags >> 6);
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

describe("wakes", () => {
  const wakes = (u: UnitState, zoom = 6) => play([u], [], 10, zoom).wakes;

  it("follow ships under way, and grow with their speed", () => {
    // None before it has gathered way.
    expect(play([unit("Warship")]).wakes).toEqual([]);
    const [first] = play([unit("Warship")], [], 5).wakes;
    const [later] = wakes(unit("Warship"));
    expect(later.y).toBeCloseTo(20);
    expect(later.lastY).toBeCloseTo(20);
    expect(later.x).toBeGreaterThan(later.lastX);
    // Along the way it came, the latest first.
    expect(later.path.length).toBeGreaterThan(0);
    expect(later.path[0]).toBeLessThanOrEqual(later.x);
    expect(later.power).toBeGreaterThan(first.power);
    expect(later.power).toBeLessThanOrEqual(1);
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

describe("tickProgress", () => {
  it("goes from the last tile to the next, and waits there", () => {
    expect(tickProgress(1000, 1000, 100)).toBe(0);
    expect(tickProgress(1050, 1000, 100)).toBeCloseTo(0.5);
    expect(tickProgress(1900, 1000, 100)).toBe(1);
  });
});
