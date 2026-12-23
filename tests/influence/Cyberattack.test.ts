import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CYBER_WAVE_TICKS,
  INFLUENCE_SAFE_TICKS,
  INFLUENCE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { planEmpShot } from "@sovnation/engine/execution/strike/EmpShot";
import type { Player, Unit } from "@sovnation/engine/game/Game";
import { expectSnapshotRoundTrip } from "../util/Snapshot";
import { linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Cyberattaque", a country in the dark. */

const { Human } = PlayerType;
const DARK = INFLUENCE_TICKS.cyberattack;

let w: World;
let author: Player;
let prey: Player;
let capital: Unit;
let near: Unit;
let far: Unit;

const at = (x: number, y: number) => w.game.ref(x, y);
const off = (u: Unit) => u.isUnderConstruction();

beforeEach(async () => {
  w = await world([
    ["author", Human, 40],
    ["prey", Human, 160],
  ]);
  [author, prey] = w.players;
  prey.setSpawnTile(at(60, 100));
  far = prey.buildUnit(UnitType.SAMLauncher, at(190, 100), {});
  near = prey.buildUnit(UnitType.MissileSilo, at(80, 100), {});
  capital = prey.buildUnit(UnitType.City, at(60, 100), {});
});

test("the dark goes from the capital outwards, and light comes back so", () => {
  w.order(author, "cyberattack", { on: prey });
  w.run(1);
  expect([off(capital), off(near), off(far)]).toEqual([true, false, false]);
  w.run(4);
  expect([off(capital), off(near), off(far)]).toEqual([true, true, false]);
  w.run(CYBER_WAVE_TICKS);
  expect([off(capital), off(near), off(far)]).toEqual([true, true, true]);
  expect(linesOf(w, prey)).toContain("cyberattack_on_you");
  w.run(DARK - CYBER_WAVE_TICKS - 4);
  expect([off(capital), off(near), off(far)]).toEqual([false, true, true]);
  w.run(CYBER_WAVE_TICKS + 2);
  expect([off(capital), off(near), off(far)]).toEqual([false, false, false]);
  expect(linesOf(w, prey)).toContain("cyberattack_over");
  expect(w.news.map((n) => n.event)).toEqual(["began", "ended"]);
});

test("its soldiers still fight, posts and people stay as they were", () => {
  const post = prey.buildUnit(UnitType.DefensePost, at(45, 100), {});
  const before = prey.troops();
  w.order(author, "cyberattack", { on: prey });
  w.run(CYBER_WAVE_TICKS + 2);
  expect(off(post)).toBe(false);
  expect(prey.troops()).toBe(before);
  expect(w.game.wars().atWar(author, prey)).toBe(false);
});

test("a missile still puts out what the dark spares", () => {
  const post = prey.buildUnit(UnitType.DefensePost, at(45, 100), {});
  author.buildUnit(UnitType.City, at(30, 100), {});
  author.addGold(100_000_000n);
  w.order(author, "cyberattack", { on: prey });
  w.run(CYBER_WAVE_TICKS + 2);
  expect(planEmpShot(w.game, author, post.tile())).toHaveProperty("launcher");
  // The limit still holds for what missiles put out themselves.
  const next = prey.buildUnit(UnitType.DefensePost, at(45, 60), {});
  post.disable(300);
  expect(planEmpShot(w.game, author, next.tile())).toMatchObject({
    block: "too_many",
  });
});

test("what is built meanwhile waits for the light too", () => {
  w.order(author, "cyberattack", { on: prey });
  w.run(CYBER_WAVE_TICKS + 5);
  const late = prey.buildUnit(UnitType.MissileSilo, at(100, 50), {});
  w.run(6);
  expect(off(late)).toBe(true);
  w.run(DARK);
  expect(off(late)).toBe(false);
});

test("a country without anything electric can't be attacked", () => {
  expect(w.aim(prey, "cyberattack", { on: author })).toMatchObject({
    block: "nothing_to_stop",
    size: 0,
  });
});

test("the same country is safe for a while, and costs what it is worth", () => {
  const small = w.aim(author, "cyberattack", { on: prey }).price;
  for (let i = 0; i < 20; i++) {
    prey.buildUnit(UnitType.City, at(60 + i * 5, 40), {});
  }
  expect(w.aim(author, "cyberattack", { on: prey }).price).toBeGreaterThan(
    small * 1.5,
  );
  w.order(author, "cyberattack", { on: prey });
  w.run(DARK + CYBER_WAVE_TICKS + 1);
  expect(w.aim(author, "cyberattack", { on: prey }).block).toBe("sheltered");
  w.run(INFLUENCE_SAFE_TICKS.cyberattack);
  expect(w.aim(author, "cyberattack", { on: prey }).block).toBe(null);
});

test("a save in the middle of it goes on the same", async () => {
  w.order(author, "cyberattack", { on: prey });
  w.run(12);
  await expectSnapshotRoundTrip(w.game, "big_plains", 250);
});
