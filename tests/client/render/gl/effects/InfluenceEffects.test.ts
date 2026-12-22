import { InfluenceEffects } from "src/client/render/gl/effects/InfluenceEffects";
import type { Kitchen } from "src/client/render/gl/effects/recipes";
import type { Shown } from "src/client/render/gl/influence/InfluenceBoard";
import { risingOf } from "src/client/render/gl/influence/rising";
import { type Particle, Ramp } from "src/client/render/gl/passes/ParticlePass";
import type { InfluenceVisual, UnitState } from "src/client/render/types";
import { describe, expect, it } from "vitest";

const W = 200;
const ME = 1;
const OTHER = 2;
const HIRED = 3;

function town(id: number, x: number, y: number, owner = ME): UnitState {
  return {
    ...{ id, unitType: "City", pos: y * W + x, ownerID: owner },
    ...{ isActive: true, underConstruction: false },
  } as UnitState;
}

/** Mine up to column 99, a neighbour's from there on. */
class Scene {
  readonly thrown: Particle[] = [];
  private seed = 1;
  readonly effects = new InfluenceEffects({
    mapW: W,
    me: () => this.me,
    colorOf: () => [0.8, 0.2, 0.2],
    sees: (x) => x < this.seen,
    dayAt: () => this.day,
    isUnpaid: (id) => id === HIRED,
  });
  seen = W;
  border = 100;
  day = 1;

  constructor(
    over: Partial<InfluenceVisual>,
    private readonly me = ME,
    readonly units = [town(1, 80, 50), town(2, 84, 90)],
  ) {
    const visual = {
      ...{ id: 4, kind: "mobilization", target: ME, other: 0 },
      ...{ endedTick: null, yours: false, tiles: null, ...over },
    } as InfluenceVisual;
    const area = { minX: 0, minY: 0, maxX: W, maxY: W };
    const tiles = visual.tiles;
    const shown: Shown = {
      ...{ visual, from: 10, to: 70, area, x: 80, y: 50, reach: 60 },
      ...{ near: false, rising: tiles && risingOf(tiles, W, 4) },
    };
    this.effects.set([shown], {
      isLand: () => true,
      ownerAt: (x) => (x < this.border ? ME : OTHER),
    });
  }

  /** What is thrown on the map from one second of the game to another. */
  play(from: number, to: number): Particle[] {
    this.thrown.length = 0;
    const kitchen: Kitchen = {
      particle: (p) => this.thrown.push(p),
      blast: () => {},
      flash: () => {},
      density: 1,
      random: () => {
        this.seed = (this.seed * 16807) % 2147483647;
        return this.seed / 2147483647;
      },
    };
    const units = new Map(this.units.map((u) => [u.id, u]));
    for (let t = from * 10; t < to * 10; t++) {
      this.effects.tick(kitchen, units, t);
    }
    return this.thrown.slice();
  }
}

const soldiers = (all: Particle[]) =>
  all.filter((p) => p.ramp === Ramp.Soldier);

describe("a general mobilization", () => {
  it("sends soldiers from each town to the border, then brings them home", () => {
    const s = new Scene({});
    const out = soldiers(s.play(10, 25));
    expect(out.length).toBeGreaterThan(80);
    for (const p of out) {
      expect(p.vx!).toBeGreaterThan(0);
      // None walks into the neighbour's.
      expect(p.x + p.vx! * p.life).toBeLessThan(101);
    }
    expect(soldiers(s.play(26, 64))).toHaveLength(0);
    const home = soldiers(s.play(65, 70));
    expect(home.length).toBeGreaterThan(20);
    for (const p of home) {
      expect(p.vx!).toBeLessThan(0);
      expect(p.life + (p.delay ?? 0)).toBeLessThan(6.5);
    }
    expect(soldiers(s.play(70, 75))).toHaveLength(0);
  });

  it("brings them home from where the border is by then", () => {
    const s = new Scene({});
    s.play(10, 25);
    s.border = 88;
    for (const p of soldiers(s.play(65, 70))) expect(p.x).toBeLessThan(90);
  });

  it("is quieter in somebody else's country, and nothing out of view", () => {
    const mine = soldiers(new Scene({}).play(10, 25)).length;
    const theirs = soldiers(new Scene({}, OTHER).play(10, 25)).length;
    expect(theirs).toBeGreaterThan(0);
    expect(theirs).toBeLessThan(mine * 0.7);
    const away = new Scene({});
    away.seen = 10;
    expect(away.play(10, 25)).toHaveLength(0);
  });
});

describe("a column of soldiers", () => {
  /** Share of them with a torch, and the light they say they are in. */
  function column(day: number) {
    const s = new Scene({});
    s.day = day;
    const seeds = soldiers(s.play(10, 25)).map((p) => p.seed!);
    const torches = seeds.filter((x) => x >= 0.5);
    return {
      share: torches.length / seeds.length,
      light: seeds.map((x) => (x >= 0.5 ? x - 0.5 : x) / 0.49),
    };
  }

  it("carries more torches by night", () => {
    const [night, noon] = [column(0), column(1)];
    expect(noon.share).toBeGreaterThan(0.04);
    expect(noon.share).toBeLessThan(0.17);
    expect(night.share).toBeGreaterThan(noon.share + 0.03);
    expect(night.share).toBeLessThan(0.28);
  });

  it("knows how light it is", () => {
    for (const day of [0, 0.4, 1]) {
      for (const light of column(day).light) expect(light).toBeCloseTo(day);
    }
  });
});

describe("a cyberattack", () => {
  it("leaves alone what needs no power", () => {
    const post = { ...town(1, 80, 50), unitType: "Defense Post" } as UnitState;
    const cut = { kind: "cyberattack" } as const;
    expect(new Scene(cut, ME, [post]).play(11, 60)).toHaveLength(0);
    expect(new Scene(cut).play(11, 60).length).toBeGreaterThan(5);
  });
});

describe("a bounty", () => {
  function takenBy(taker: number, pot = 1000, times = 1) {
    const s = new Scene({ kind: "bounty", pot });
    s.play(10, 11);
    let coins = 0;
    for (let n = 0; n < times; n++) {
      s.effects.landTaken(90, 50, ME, taker);
      coins += s.play(12 + n, 13 + n).length;
    }
    return coins;
  }

  it("shows coins where land pays, once each", () => {
    const once = takenBy(OTHER);
    expect(once).toBeGreaterThan(0);
    expect(takenBy(OTHER, 1000, 4)).toBe(once);
  });

  it("shows none for hired soldiers, nor when nothing is left", () => {
    expect(takenBy(HIRED)).toBe(0);
    expect(takenBy(OTHER, 0)).toBe(0);
  });
});

describe("a guerrilla", () => {
  it("fires a few shots as long as it lasts", () => {
    const tiles: number[] = [];
    for (let y = 40; y < 70; y++) {
      for (let x = 40; x < 80; x++) tiles.push(y * W + x);
    }
    const s = new Scene({ kind: "guerrilla", other: OTHER, tiles });
    expect(s.play(10, 11)).toHaveLength(0);
    const all = s.play(12, 32);
    expect(all.length).toBeGreaterThan(20);
    expect(all.length).toBeLessThan(400);
    expect(s.play(70, 75)).toHaveLength(0);
  });
});
