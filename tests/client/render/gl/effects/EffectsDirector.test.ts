import { beforeEach, describe, expect, it } from "vitest";
import {
  EffectsDirector,
  iceOpens,
  type SeaWord,
} from "../../../../../src/client/render/gl/effects/EffectsDirector";
import type { FrontSense } from "../../../../../src/client/render/gl/effects/FrontLines";
import {
  BlastKind,
  type Blast,
} from "../../../../../src/client/render/gl/passes/BlastPass";
import {
  Ramp,
  type Particle,
} from "../../../../../src/client/render/gl/passes/ParticlePass";
import {
  Courses,
  placeOf,
  type Road,
} from "../../../../../src/client/render/gl/units/Courses";
import { TickClock } from "../../../../../src/client/render/gl/units/TickClock";
import { drawnSize } from "../../../../../src/client/render/gl/units/UnitLooks";
import {
  Ending,
  fallen,
  Wrecks,
  type Wreck,
} from "../../../../../src/client/render/gl/units/Wrecks";
import type {
  DeadUnitFx,
  UnitState,
} from "../../../../../src/client/render/types";

const W = 1000;
const nobody: FrontSense = {
  ownerAt: () => 0,
  troopsAt: () => 0,
  attack: () => 0,
  usual: () => 1,
  tilesOf: () => 0,
  home: () => 0,
  army: () => 0,
  great: () => 1,
  me: () => 0,
};

interface Scorch {
  x: number;
  y: number;
  reach: number;
  quiet: number;
  spread: number;
}

class Stage {
  particles: Particle[] = [];
  blasts: Blast[] = [];
  wrecks: Wreck[] = [];
  scorched: Scorch[] = [];
  words: { x: number; y: number; word: SeaWord }[] = [];
  me = 0;
  readonly director: EffectsDirector;
  readonly roads = new Map<number, Road>();
  isLand = (_x: number, _y: number): boolean => false;

  constructor() {
    let n = 0;
    this.director = new EffectsDirector(
      {
        emit: (p) => this.particles.push(p),
        add: (b) => this.blasts.push(b),
        roadOf: (id) => this.roads.get(id),
        smokeOf: () => undefined,
        tickSeconds: () => 0.1,
        touching: () => [],
        dayAt: () => 1,
        isUnpaid: () => false,
        isLand: (x, y) => this.isLand(x, y),
        word: (x, y, word) => this.words.push({ x, y, word }),
        flash: () => {},
        cancel: () => {},
        wreck: (w) => this.wrecks.push(w),
        scorch: (x, y, reach, quiet, spread) =>
          this.scorched.push({ x, y, reach, quiet, spread }),
      },
      W,
      () => [0.8, 0.2, 0.2],
      { ...nobody, me: () => this.me },
      () => (n = (n * 16807 + 11) % 2147483647) / 2147483647,
    );
    this.look(4);
  }

  look(zoom: number, x = 500, y = 500, half = 120): void {
    this.director.setView(
      { minX: x - half, minY: y - half, maxX: x + half, maxY: y + half },
      zoom,
    );
  }

  dies(unitType: string, more: Partial<DeadUnitFx> = {}, x = 500, y = 500) {
    this.director.deaths([
      {
        unitType,
        pos: y * W + x,
        reachedTarget: false,
        ownerSmallID: 1,
        heading: 0,
        ...more,
      },
    ]);
  }

  kinds(kind: BlastKind): Blast[] {
    return this.blasts.filter((b) => b.kind === kind);
  }

  /** Seconds until the last of it is gone. */
  get lasts(): number {
    return Math.max(
      ...[...this.particles, ...this.blasts].map(
        (p) => (p.delay ?? 0) + p.life,
      ),
    );
  }
}

describe("the ice that breaks", () => {
  const at = 500 * W + 500;
  const floes = (s: Stage) => s.particles.filter((p) => p.ramp === Ramp.Floe);
  let stage: Stage;
  beforeEach(() => {
    stage = new Stage();
  });

  it("jumps where the hole gets to, the rim last", () => {
    stage.director.iceBroken("Hydrogen Bomb", at, 74);
    const { quiet, spread } = iceOpens("Hydrogen Bomb");
    expect(floes(stage).length).toBeGreaterThan(20);
    for (const p of floes(stage)) {
      const far = Math.hypot(p.x - 500.5, p.y - 500.5) / 74;
      expect(far).toBeLessThanOrEqual(1);
      expect(p.delay! - quiet).toBeGreaterThanOrEqual(far * spread - 1e-6);
      expect(p.delay! - quiet).toBeLessThan(far * spread + 0.2);
    }
  });

  it("opens at the pace of the blast that is drawn", () => {
    stage.dies("Atom Bomb", { reachedTarget: true });
    expect(stage.scorched[0]).toMatchObject(iceOpens("Atom Bomb"));
  });

  it("shows nothing off screen", () => {
    stage.director.iceBroken("Atom Bomb", 40 * W + 40, 36);
    expect(stage.particles).toHaveLength(0);
  });

  it("is pushed aside by the ship that cut it, not by one in open water", () => {
    const ship = (id: number, x: number, lastX: number): UnitState =>
      ({
        id,
        unitType: "Aircraft Carrier",
        ownerID: 1,
        isActive: true,
        targetable: true,
        targetTile: null,
        health: 6000,
        pos: 500 * W + x,
        lastPos: 500 * W + lastX,
      }) as unknown as UnitState;
    const sails = (s: Stage) => {
      for (let x = 500; x < 504; x++) {
        s.director.tick(new Map([[1, ship(1, x + 1, x)]]), x);
      }
    };
    sails(stage);
    expect(floes(stage)).toHaveLength(0);

    const cuts = new Stage();
    cuts.director.iceBroken("Aircraft Carrier", 500 * W + 502, 0);
    sails(cuts);
    expect(floes(cuts).length).toBeGreaterThan(0);
    // Ahead of the ship's middle: that is where the bow is.
    for (const p of floes(cuts)) expect(p.x).toBeGreaterThan(503);
  });
});

describe("what the map shows of an event", () => {
  let stage: Stage;
  beforeEach(() => {
    stage = new Stage();
  });

  it("draws nothing for what happens off screen", () => {
    stage.dies("Warship", { fell: true }, 40, 40);
    stage.dies("Atom Bomb", { reachedTarget: true }, 40, 40);
    expect(stage.blasts).toHaveLength(0);
    expect(stage.particles).toHaveLength(0);
  });

  it("gives each bomb its own explosion, the bigger the longer", () => {
    const lasts = ["Atom Bomb", "Hydrogen Bomb"].map((type) => {
      const s = new Stage();
      s.dies(type, { reachedTarget: true });
      return s.lasts;
    });
    expect(lasts[1]).toBeGreaterThan(lasts[0] * 1.3);

    stage.dies("Atom Bomb", { reachedTarget: true });
    expect(stage.kinds(BlastKind.Dome).length).toBeGreaterThan(0);
    expect(stage.kinds(BlastKind.Cloud)).toHaveLength(0);
    const h = new Stage();
    h.dies("Hydrogen Bomb", { reachedTarget: true });
    expect(h.kinds(BlastKind.Cloud).length).toBeGreaterThan(0);
    expect(h.kinds(BlastKind.Dome)).toHaveLength(0);
    const m = new Stage();
    m.dies("MIRV Warhead", { reachedTarget: true });
    expect(m.kinds(BlastKind.Lance).length).toBeGreaterThan(0);
  });

  it("lets the ground burn only once the fire gets there", () => {
    stage.dies("Hydrogen Bomb", { reachedTarget: true });
    const [fire] = stage.scorched;
    expect(fire).toMatchObject({ x: 500.5, y: 500.5 });
    expect(fire.quiet).toBeGreaterThan(0.3);
    expect(fire.spread).toBeGreaterThan(1);
  });

  it("shows guns at sea from far, larger than life", () => {
    const seen = [4, 0.6, 0.3].map((zoom) => {
      const s = new Stage();
      s.look(zoom);
      s.dies("Shell", { reachedTarget: true, overLand: false });
      return s.particles.length + s.blasts.length;
    });
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[1]).toBeGreaterThan(0);
    expect(seen[2]).toBe(0);
  });

  it("raises a column of water where a shell is lost", () => {
    stage.dies("Shell", { reachedTarget: false, overLand: false });
    expect(stage.kinds(BlastKind.Splash)).toHaveLength(3);
    const ashore = new Stage();
    ashore.dies("Shell", { reachedTarget: false, overLand: true });
    expect(ashore.blasts).toHaveLength(0);
  });

  it("says when a cargo ship is taken, to those it concerns only", () => {
    const words = [1, 2, 3].map((me) => {
      const s = new Stage();
      s.me = me;
      [1, 1, 2, 2].forEach((ownerID, i) =>
        s.director.tick(
          new Map([
            [
              1,
              {
                id: 1,
                unitType: "Trade Ship",
                ownerID,
                isActive: true,
                targetable: true,
                targetTile: null,
                health: null,
                pos: 500 * W + 500 + i,
                lastPos: 500 * W + 499 + i,
              } as unknown as UnitState,
            ],
          ]),
          i,
        ),
      );
      return s.words.map((w) => w.word);
    });
    expect(words).toEqual([["robbed"], ["prize"], []]);
  });

  it("sinks each ship its own way, the carrier longest of all", () => {
    stage.dies("Aircraft Carrier", { fell: true });
    stage.dies("Warship", { fell: true });
    stage.dies("Submarine", { fell: true });
    const [carrier, warship, sub] = [
      "Aircraft Carrier",
      "Warship",
      "Submarine",
    ].map((type) => stage.wrecks.find((w) => w.type === type)!);
    expect(carrier.ending).toBe(Ending.Breaks);
    expect(warship.ending).toBe(Ending.Sinks);
    expect(carrier.seconds).toBeGreaterThan(warship.seconds * 1.5);
    expect(warship.seconds).toBeGreaterThan(sub.seconds);
  });

  it("drops many canopies, none of them huge", () => {
    stage.dies("Transport Plane", { reachedTarget: true, fell: false });
    const canopies = stage.kinds(BlastKind.Canopy);
    expect(canopies.length).toBeGreaterThan(20);
    for (const c of canopies) {
      expect(c.size).toBeGreaterThan(1.5);
      expect(c.size).toBeLessThan(2.6);
    }
    expect(stage.wrecks[0].ending).toBe(Ending.Leaves);
  });

  it("rings a drop from afar without touching the canopies", () => {
    stage.dies("Transport Plane", { reachedTarget: true, fell: false });
    const [ring] = stage.kinds(BlastKind.Beacon);
    const clear = ring.size * ring.angle!;
    for (const c of stage.kinds(BlastKind.Canopy)) {
      expect(Math.hypot(c.x - ring.x, c.y - ring.y)).toBeLessThan(clear);
    }
  });

  it("rings one place once, whatever the number of planes", () => {
    const plane = { reachedTarget: true, fell: false };
    stage.dies("Transport Plane", plane);
    stage.dies("Transport Plane", plane, 510, 496);
    expect(stage.kinds(BlastKind.Beacon)).toHaveLength(1);
    stage.dies("Transport Plane", plane, 590, 420);
    expect(stage.kinds(BlastKind.Beacon)).toHaveLength(2);
  });

  it("asks a weak PC for far fewer particles", () => {
    const poor = new Stage();
    poor.director.setAllowance(0.25);
    for (const s of [stage, poor]) s.dies("Aircraft Carrier", { fell: true });
    expect(poor.particles.length).toBeLessThan(stage.particles.length * 0.45);
  });

  it("only ever asks for finite places, sizes and times", () => {
    const types = [
      "Atom Bomb",
      "Hydrogen Bomb",
      "MIRV",
      "MIRV Warhead",
      "Cruise Missile",
      "SAM Missile",
      "Shell",
      "Aircraft Carrier",
      "Warship",
      "Submarine",
      "Transport",
      "Trade Ship",
      "Transport Plane",
      "Cargo Plane",
      "Fighter Jet",
      "Bomber",
      "Train",
      "City",
      "Missile Silo",
    ];
    for (const type of types) {
      for (const reachedTarget of [true, false]) {
        for (const fell of [true, false]) {
          for (const overLand of [true, false]) {
            stage.dies(type, { reachedTarget, fell, overLand, heading: 1.2 });
          }
        }
      }
    }
    const made = [...stage.particles, ...stage.blasts];
    expect(made.length).toBeGreaterThan(1000);
    const wrong = made.filter(
      (it) =>
        !(it.life > 0 && it.size > 0) ||
        Object.values(it)
          .flat()
          .some((v) => typeof v === "number" && !Number.isFinite(v)),
    );
    expect(wrong).toEqual([]);
  });
});

describe("units on their way out", () => {
  const wreck: Wreck = {
    type: "Bomber",
    ending: Ending.Falls,
    owner: 3,
    x: 10,
    y: 20,
    heading: 0,
    seconds: 2,
    way: 12,
  };

  it("shows a wreck for its time, then forgets it", () => {
    let now = 0;
    const wrecks = new Wrecks(() => now);
    wrecks.add({ ...wreck, delay: 1 });
    expect(wrecks.views()).toHaveLength(0);
    now = 2;
    expect(wrecks.views()[0]).toMatchObject({ owner: 3, gone: 128 });
    now = 3.1;
    expect(wrecks.views()).toHaveLength(0);
    expect(wrecks.size).toBe(0);
  });

  it("slows a falling plane down, not one that leaves", () => {
    const half = fallen(wreck, 0.5).x - wreck.x;
    expect(half).toBeGreaterThan(8);
    expect(fallen(wreck, 1).x).toBeCloseTo(22);
    const leaves = fallen({ ...wreck, ending: Ending.Leaves }, 0.5);
    expect(leaves.x - wreck.x).toBeCloseTo(6);
  });

  it("runs a boat up on its beach from where it is seen", () => {
    const stage = new Stage();
    const road = { x: 498.5, y: 500.5, dx: 1, dy: 0, heading: 0.1 };
    stage.roads.set(9, road);
    stage.dies("Transport", { reachedTarget: true, unitID: 9 });
    const [boat] = stage.wrecks;
    const at = (seconds: number) => fallen(boat, seconds / boat.seconds);
    expect(at(0)).toEqual({ x: 498.5, y: 500.5 });
    // As fast as it was: ten tiles a second.
    expect(at(0.02).x - 498.5).toBeGreaterThan(0.17);
    expect(at(0.02).x - 498.5).toBeLessThan(0.21);
    expect(at(0.8)).toEqual({ x: 500.5, y: 500.5 });
    expect(at(5)).toEqual({ x: 500.5, y: 500.5 });
  });

  it("leaves one that nobody saw come on its beach", () => {
    const stage = new Stage();
    stage.dies("Transport", { reachedTarget: true, unitID: 9 });
    expect(fallen(stage.wrecks[0], 0)).toEqual({ x: 500.5, y: 500.5 });
  });

  it("never keeps more than it can draw", () => {
    const wrecks = new Wrecks(() => 0);
    for (let i = 0; i < 500; i++) wrecks.add(wreck);
    expect(wrecks.size).toBeLessThanOrEqual(60);
  });
});

describe("The spray of ships", () => {
  const sails = (isLand: (x: number, y: number) => boolean): Particle[] => {
    const stage = new Stage();
    stage.isLand = isLand;
    for (let t = 0; t < 40; t++) {
      const ship = {
        id: 1,
        unitType: "Warship",
        ownerID: 1,
        pos: 500 * W + 481 + t,
        lastPos: 500 * W + 480 + t,
        isActive: true,
        targetable: true,
        health: null,
        targetTile: null,
        trainType: null,
      } as Partial<UnitState> as UnitState;
      stage.director.tick(new Map([[1, ship]]));
    }
    return stage.particles.filter((p) => p.ramp === Ramp.Foam);
  };

  it("flies at sea", () => {
    expect(sails(() => false).length).toBeGreaterThan(20);
  });

  it("never falls on the banks of a river", () => {
    const bank = (_x: number, y: number) => y < 499 || y > 501;
    for (const p of sails(bank)) {
      expect(bank(p.x, Math.floor(p.y))).toBe(false);
      const end = p.y + (p.vy ?? 0) * p.life * 0.7;
      expect(bank(p.x, Math.floor(end))).toBe(false);
    }
    expect(sails((_x, y) => y !== 500)).toHaveLength(0);
  });
});

describe("The fire of missiles", () => {
  const TICK_MS = 100;
  const fly = (unitType: string) => {
    const stage = new Stage();
    const clock = new TickClock(TICK_MS);
    const courses = new Courses(W);
    /** What is born, how far ahead of the middle of the missile. */
    const ahead: number[] = [];
    for (let t = 1; t < 30; t++) {
      const now = t * TICK_MS;
      const pos = 500 * W + 440 + t * 4;
      const u = {
        ...{ id: 1, unitType, ownerID: 1, pos, lastPos: pos - 4 },
        ...{ isActive: true, targetable: true, health: null },
        ...{ targetTile: null, trainType: null },
      } as Partial<UnitState> as UnitState;
      courses.begin(clock.tick(now), t);
      const course = courses.step(u, t);
      stage.roads.set(1, courses.roadOf(1)!);
      stage.particles = [];
      stage.director.tick(new Map([[1, u]]));
      if (t < 10) continue;
      for (const { x, delay = 0 } of stage.particles) {
        if (delay * 1000 >= TICK_MS) continue;
        ahead.push(x - placeOf(course, clock.glide(now + delay * 1000)).x);
      }
    }
    return ahead;
  };

  it("comes out of their tail, wherever they are drawn", () => {
    for (const type of ["Atom Bomb", "Hydrogen Bomb", "MIRV"]) {
      const ahead = fly(type);
      const tail = -drawnSize(type, 4).length * 0.44;
      expect(ahead.length, type).toBeGreaterThan(20);
      // A tile and a half of play, there and behind it.
      expect(Math.max(...ahead), type).toBeLessThan(tail + 1.5);
      expect(Math.min(...ahead), type).toBeGreaterThan(tail - 4.5);
    }
  });

  it("goes with them: they blow up where they were seen", () => {
    const stage = new Stage();
    stage.roads.set(9, { x: 480.5, y: 500.5, dx: 4, dy: 0, heading: 0 });
    stage.dies("Atom Bomb", { unitID: 9 });
    expect(stage.blasts[0]).toMatchObject({ x: 480.5, y: 500.5 });
    stage.blasts = [];
    stage.dies("Atom Bomb", { unitID: 9, reachedTarget: true });
    expect(stage.blasts[0]).toMatchObject({ x: 500.5, y: 500.5 });
  });
});
