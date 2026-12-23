import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import en from "../../../../resources/lang/en.json";
import fr from "../../../../resources/lang/fr.json";
import { seaAt, whereIs } from "../../../../src/client/render/gl/sea/SeaAt";
import { seaPicture } from "../../../../src/client/render/gl/sea/SeaAtlas";
import { CLOSE } from "../../../../src/client/render/gl/sea/SeaBeds";
import { SeaPlan } from "../../../../src/client/render/gl/sea/SeaPlan";
import {
  BIRDS,
  FLYING_FISH,
  KNOWN_WRECKS,
  SPECIES,
  WORKS,
} from "../../../../src/client/render/gl/sea/SeaRegions";
import {
  Kin,
  lying,
  SEA_CELL,
  type SeaThing,
  Way,
} from "../../../../src/client/render/gl/sea/SeaThing";
import { SeaWar } from "../../../../src/client/render/gl/sea/SeaWar";
import type { DeadUnitFx } from "../../../../src/client/render/types";

const W = 4120;
const H = 2060;
const bytes = readFileSync("resources/maps/world4000/map.bin");
const terrainAt = (x: number, y: number) => bytes[y * W + x];
const plan = new SeaPlan(W, H, terrainAt);
const { waters } = plan;

/** Squares around a place, so many each way. */
function around(lon: number, lat: number, reach: number): SeaThing[] {
  const cx = Math.floor(waters.xOf(lon) / SEA_CELL);
  const cy = Math.floor(waters.yOf(lat) / SEA_CELL);
  const all: SeaThing[] = [];
  for (let j = -reach; j <= reach; j++) {
    for (let i = -reach; i <= reach; i++) {
      all.push(...plan.at(cx + i, cy + j).things);
    }
  }
  return all;
}

const PLACES: Record<string, SeaThing[]> = {
  tunisia: around(11, 35, 3),
  bahamas: around(-77, 24, 3),
  barrier: around(149, -18, 3),
  norway: around(8, 63, 3),
  amazon: around(-60, -3, 3),
  ocean: around(-35, 10, 3),
  japan: around(139, 36, 3),
};
const ALL = Object.values(PLACES).flat();

describe("the plan of the seas", () => {
  it("is always the same", () => {
    const again = new SeaPlan(W, H, terrainAt);
    const cx = Math.floor(waters.xOf(-77) / SEA_CELL);
    const cy = Math.floor(waters.yOf(24) / SEA_CELL);
    // Whatever was looked at before.
    again.at(cx + 5, cy + 2);
    expect(again.at(cx, cy)).toEqual(plan.at(cx, cy));
  });

  it("keeps all that lies there, and all that swims, in the water", () => {
    expect(ALL.length).toBeGreaterThan(500);
    for (const t of ALL) {
      if (t.way === Way.Flies) continue;
      for (let s = 0; s < 60; s += 7) {
        const at = whereIs(t, s) ?? [t.x, t.y];
        expect(waters.off(...at), `${t.name} ${at}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("has each region's own life", () => {
    const names = (of: SeaThing[]) => new Set(of.map((t) => t.name));
    expect(names(PLACES.bahamas)).toContain("reef");
    expect(names(PLACES.barrier)).toContain("reef");
    expect(names(PLACES.tunisia)).toContain("meadow");
    expect(names(PLACES.norway)).toContain("kelp");
    expect(names(PLACES.norway)).not.toContain("reef");
    const lilies = PLACES.amazon.filter((t) => t.name === "giantlily");
    expect(lilies.length).toBeGreaterThan(0);
    for (const t of lilies) expect(waters.fresh(t.x, t.y)).toBe(true);
  });

  it("leaves most of the sea bare from afar, and fills it from close by", () => {
    const squares = 49 * Object.keys(PLACES).length;
    const far = ALL.filter((t) => t.near < 3).length / squares;
    const mid = ALL.filter((t) => t.near < CLOSE).length / squares;
    const close = ALL.length / squares;
    expect(far).toBeLessThan(2);
    expect(mid).toBeLessThan(10);
    expect(close).toBeGreaterThan(mid * 1.3);
    // What a screen can hold at its fullest costs one short draw call.
    expect(close).toBeLessThan(30);
  });

  it("has a name in both languages for each thing", () => {
    const names = new Set([
      ...ALL.map((t) => t.name),
      ...[...SPECIES, ...BIRDS, ...FLYING_FISH, ...WORKS].map((s) => s.name),
      ...KNOWN_WRECKS.map((w) => `wreck.${w.name}`),
      ...["trade", "war", "sub", "carrier", "boat"].map((w) => `wreck.${w}`),
      ...["oil", "silt", "flotsam", "lotus", "hyacinth", "salmon"],
      ...["bleached", "dead", "healing", "torn", "regrowing"].map(
        (s) => `state.${s}`,
      ),
    ]);
    for (const { sea } of [en, fr]) {
      for (const name of names) {
        let at: unknown = sea;
        for (const k of name.split("."))
          at = (at as Record<string, unknown>)[k];
        expect(typeof at, name).toBe("string");
      }
    }
  });
});

describe("the war at sea", () => {
  // Off Mahdia: water all around, not too deep.
  const x = waters.xOf(12.2);
  const y = waters.yOf(35.1);
  const thing = (kin: Kin, more: Partial<SeaThing> = {}): SeaThing => ({
    ...lying(seaPicture("bommie0"), x, y, 0, "reef", kin, 3, 0.5),
    ...more,
  });
  const lost = (more: Partial<DeadUnitFx>): DeadUnitFx => ({
    unitType: "Trade Ship",
    pos: Math.floor(y) * W + Math.floor(x),
    reachedTarget: false,
    ownerSmallID: 1,
    ...more,
  });
  const all = { minX: 0, minY: 0, maxX: W, maxY: H };
  const at = (war: SeaWar, now: number): SeaThing[] => {
    war.state(all, now);
    return war.things(now);
  };

  const harm = (war: SeaWar, t: SeaThing, now: number) => {
    war.state(all, now);
    return war.harm(t, now);
  };

  it("bleaches a reef, kills it, and lets it grow back", () => {
    const war = new SeaWar(waters, W);
    const reef = thing(Kin.Reef);
    expect(war.state(all, 99)).toBe("");
    war.deaths([lost({ unitType: "Atom Bomb", reachedTarget: true })], 100);
    const hurt = (t: number) => harm(war, reef, t)!.hurt;
    expect(hurt(101.5)).toBeGreaterThan(0.9);
    expect(hurt(101.5)).toBeLessThan(1.2);
    expect(hurt(144)).toBeGreaterThan(1.9);
    expect(hurt(400)).toBeLessThan(hurt(200));
    expect(hurt(744)).toBeLessThan(0.05);
    expect(war.state(all, 800)).toBe("");
    // Out of its reach nothing happened.
    war.deaths([lost({ unitType: "Atom Bomb", reachedTarget: true })], 900);
    expect(harm(war, { ...reef, x: x + 31 }, 940)!.hurt).toBe(0);
  });

  it("does nothing when the bomb was shot down", () => {
    const war = new SeaWar(waters, W);
    war.deaths([lost({ unitType: "Atom Bomb" })], 100);
    expect(war.state(all, 101)).toBe("");
  });

  it("frightens beasts, which come back", () => {
    const war = new SeaWar(waters, W);
    const east = thing(Kin.Beast, { x: x + 20, way: Way.Roams, rx: 4, ry: 2 });
    war.bomb(x, y, 30, 100);
    const now = harm(war, east, 101)!;
    expect(now.fled).toBe(100);
    // Away from it.
    expect(Math.cos(now.turn)).toBeGreaterThan(0.7);
    expect(harm(war, east, 180)!.fled).toBe(100);
    expect(harm(war, east, 230)!.fled).toBeLessThan(0);
    expect(harm(war, east, 260)!.fled).toBe(0);
  });

  it("tears nets away until they are put back", () => {
    const war = new SeaWar(waters, W);
    war.bomb(x, y, 30, 100);
    expect(harm(war, thing(Kin.Work), 150)).toBeNull();
    expect(harm(war, thing(Kin.Work), 345)).not.toBeNull();
  });

  it("leaves a wreck where a ship went down, and only there", () => {
    const war = new SeaWar(waters, W);
    // It arrived.
    war.deaths([lost({ reachedTarget: true })], 100);
    expect(at(war, 110)).toEqual([]);
    war.deaths([lost({ fell: true })], 200);
    const names = at(war, 210).map((t) => t.name);
    expect(names).toContain("wreck.trade");
    expect(names).toContain("oil");
    expect(names).toContain("flotsam");
    // The oil is gone first, then what floats, then the wreck.
    const late = at(war, 330).map((t) => t.name);
    expect(late).toEqual(["wreck.trade"]);
    expect(at(war, 441)).toEqual([]);
    // A few minutes later nothing is remembered.
    expect(war.state(all, 480)).toBe("");
  });

  it("costs nothing where nothing happened", () => {
    const war = new SeaWar(waters, W);
    war.bomb(x, y, 30, 100);
    const far = { minX: x + 400, minY: y, maxX: x + 600, maxY: y + 100 };
    expect(war.state(far, 101)).toBe("");
    expect(war.state(all, 101)).not.toBe("");
    // Between two beats nothing is sent again.
    expect(war.state(all, 102.1)).toBe(war.state(all, 103.9));
  });

  it("never puts one on land", () => {
    const war = new SeaWar(waters, W);
    const [i, j] = [waters.xOf(9), waters.yOf(34)];
    war.sink(i, j, "Warship", 100);
    expect(at(war, 110)).toEqual([]);
  });

  it("remembers so much and no more", () => {
    const war = new SeaWar(waters, W);
    for (let k = 0; k < 900; k++) {
      war.bomb((k % 60) * 60, Math.floor(k / 60) * 60, 18, 100);
      war.sink(x + (k % 20), y + (k % 7), "Trade Ship", 100);
    }
    const from = performance.now();
    war.state(all, 110);
    for (let k = 0; k < 1000; k++) war.harm(thing(Kin.Reef), 110);
    expect(performance.now() - from).toBeLessThan(200);
    expect(at(war, 110).length).toBeLessThan(500);
  });

  it("tells what is there, and in what state", () => {
    const war = new SeaWar(waters, W);
    const reef = thing(Kin.Reef);
    const turtle = thing(Kin.Beast, {
      name: "turtle",
      way: Way.Roams,
      rx: 5,
      ry: 3,
      pace: 0.1,
    });
    const look = (now: number, px = x, py = y) =>
      seaAt([reef, turtle], (t) => harm(war, t, now), px, py, now);
    expect(look(10)).toEqual({
      ...{ kind: "reef", name: "sea.reef", state: null },
      onIce: false,
    });
    expect(look(10, ...whereIs(turtle, 10)!)!.name).toBe("sea.turtle");
    expect(look(10, x + 30)).toBeNull();
    war.bomb(x, y, 30, 100);
    expect(look(110)!.state).toBe("bleached");
    expect(look(170)!.state).toBe("dead");
    expect(look(550)!.state).toBe("healing");
    expect(look(170, ...whereIs(turtle, 170)!)?.name).not.toBe("sea.turtle");
  });
});
