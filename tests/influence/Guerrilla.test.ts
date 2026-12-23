import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  GUERRILLA_MIN_TILES,
  INFLUENCE_TICKS,
  LOST_LAND_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { returnTroopsAt } from "@sovnation/engine/game/ArmyField";
import type { Player } from "@sovnation/engine/game/Game";
import { rageAt } from "../util/Events";
import { expectSameAfterSave, linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Guérilla", land just lost that rises behind the front. */

const { Human } = PlayerType;
const LONG = INFLUENCE_TICKS.guerrilla;

let w: World;
let me: Player;
let invader: Player;

const at = (x: number, y: number) => w.game.ref(x, y);

/** The invader takes a rectangle of my land. */
function invade(x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) invader.conquer(at(x, y));
  }
}
const mine = (x: number, y: number) => w.game.owner(at(x, y)) === me;

beforeEach(async () => {
  w = await world(
    [
      ["me", Human, 100],
      ["invader", Human, 100],
    ],
    { alive: true, troops: 400_000 },
  );
  [me, invader] = w.players;
  w.run(5);
});

test("land just lost and left empty comes back after a minute", () => {
  invade(70, 80, 100, 120);
  // Its army stands on its old land: nobody watches what it took.
  const aim = w.aim(me, "guerrilla", { tile: at(80, 100) });
  expect(aim).toMatchObject({ block: null, target: invader.smallID() });
  expect(aim.size).toBeGreaterThan(1000);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  expect(linesOf(w, invader)).toContain("guerrilla_on_you");
  expect(w.news[0].tiles?.length).toBe(aim.size);
  w.run(LONG - 20);
  expect(mine(80, 100)).toBe(false);
  w.run(25);
  expect(mine(80, 100)).toBe(true);
  expect(linesOf(w, me)).toContain("guerrilla_won");
  const end = w.news[w.news.length - 1];
  expect(end.event).toBe("ended");
  expect(end.tiles!.length).toBeGreaterThan(500);
  // And stands: it is not walled in and handed back at once.
  w.run(100);
  expect(mine(80, 100)).toBe(true);
});

test("soldiers left on the land chase them off", () => {
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  for (let i = 0; i < 12; i++) {
    for (let x = 72; x < 100; x += 6) {
      for (let y = 82; y < 120; y += 6) {
        returnTroopsAt(w.game, invader, at(x, y), 8_000, true);
      }
    }
    w.run(10);
  }
  w.run(LONG);
  expect(w.news.map((n) => n.event)).toEqual(["began", "broken"]);
  expect(mine(80, 100)).toBe(false);
  expect(linesOf(w, me)).toContain("guerrilla_broken");
  expect(linesOf(w, invader)).toContain("guerrilla_chased");
});

test("every screen learns which part of the land was cleared", () => {
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  const all = w.news[0].tiles!;
  // A few seconds: the guard then lines the rest of that land by itself.
  for (let i = 0; i < 5; i++) {
    for (let y = 82; y < 120; y += 6) {
      for (const x of [73, 78]) {
        returnTroopsAt(w.game, invader, at(x, y), 8_000, true);
      }
    }
    w.run(10);
  }
  const later = w.news.slice(1);
  expect(later.length).toBeGreaterThan(0);
  let before = all.length;
  for (const { event, tiles } of later) {
    expect(event).toBe("running");
    expect(tiles!.length).toBeLessThan(before);
    before = tiles!.length;
  }
  const left = new Set(later[later.length - 1].tiles);
  expect(left.has(at(75, 100))).toBe(false);
  expect(left.has(at(95, 100))).toBe(true);
});

test("an army with nobody left in it chases nobody", () => {
  // Mercenaries whose time is up: their land stays, without a soldier.
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  invader.removeTroops(invader.troops());
  for (let i = 0; i < 10; i++) {
    w.run(10);
    invader.removeTroops(invader.troops());
  }
  expect(w.news.map((n) => n.event)).toEqual(["began"]);
});

test("nobody rises in the flames, only on the land around them", () => {
  invade(70, 80, 100, 120);
  const aim = () => w.aim(me, "guerrilla", { tile: at(80, 100) });
  const all = aim().size;
  const fire = rageAt(w.game, WorldEventKind.ForestFire, at(72, 100), 14);
  const some = aim();
  expect(some.block).toBe(null);
  expect(some.size).toBeLessThan(all);
  expect(w.game.closedGround(some.tile!)).toBe(null);
  fire.radius = 80;
  expect(aim().block).toBe("closed_ground");
  fire.endAt = w.game.ticks();
  expect(aim().size).toBe(all);
});

test("nothing lost lately, nothing to rise on", () => {
  expect(w.aim(me, "guerrilla").block).toBe("nothing_lost");
  invade(98, 100, 100, 104);
  expect(w.aim(me, "guerrilla").block).toBe("nothing_lost");
  invade(70, 80, 100, 120);
  expect(w.aim(me, "guerrilla").block).toBe(null);
  expect(w.aim(me, "guerrilla").size).toBeGreaterThan(GUERRILLA_MIN_TILES);
  // Too far from it.
  expect(w.aim(me, "guerrilla", { tile: at(10, 10) }).block).toBe(
    "nothing_lost",
  );
  w.run(LOST_LAND_TICKS + 1);
  expect(w.aim(me, "guerrilla").block).toBe("nothing_lost");
});

test("a peace holds: nobody rises, and those who did go home", () => {
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  w.run(50);
  w.game.wars().sign(me, invader, w.game.ticks(), w.game.ticks() + 3000);
  w.run(20);
  const events = w.news.map((n) => n.event).filter((e) => e !== "running");
  expect(events).toEqual(["began", "broken"]);
  // Nobody was driven off, and nobody reads it.
  for (const side of [me, invader]) {
    expect(linesOf(w, side)).toContain("guerrilla_peace");
  }
  expect(linesOf(w, me)).not.toContain("guerrilla_broken");
  expect(linesOf(w, invader)).not.toContain("guerrilla_chased");
  invade(70, 120, 100, 150);
  w.run(700);
  expect(["peace", "sheltered"]).toContain(w.aim(me, "guerrilla").block);
});

test("land that changes hands under them is no defeat", async () => {
  const told = () => linesOf(w, me).filter((l) => l !== "guerrilla_peace");
  const retake = (by: Player) => {
    for (let x = 70; x < 100; x++) {
      for (let y = 80; y < 120; y++) by.conquer(at(x, y));
    }
    w.run(20);
  };
  // My own army got there first: I know.
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  w.run(20);
  retake(me);
  expect(w.news[w.news.length - 1].event).toBe("broken");
  expect(told()).not.toContain("guerrilla_broken");
  expect(told()).not.toContain("guerrilla_land_gone");
  expect(linesOf(w, invader)).not.toContain("guerrilla_chased");

  // Somebody else's: that has to be said.
  w = await world([
    ["me", Human, 100],
    ["invader", Human, 60],
    ["third", Human, 40],
  ]);
  [me, invader] = w.players;
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  w.run(20);
  retake(w.players[2]);
  expect(told()).toContain("guerrilla_land_gone");
  expect(told()).not.toContain("guerrilla_broken");
  expect(linesOf(w, invader)).not.toContain("guerrilla_chased");
});

test("a save in the middle of it goes on the same", async () => {
  invade(70, 80, 100, 120);
  w.order(me, "guerrilla", { tile: at(80, 100) });
  w.run(105);
  await expectSameAfterSave(w, LONG);
});

test("a country that lost nearly everything raises no army out of it", () => {
  invade(8, 0, 100, 200);
  // All its soldiers stand on the little it has left.
  expect(me.numTilesOwned()).toBeLessThan(2_000);
  w.order(me, "guerrilla", { tile: at(20, 100) });
  w.run(LONG - 5);
  const before = me.troops();
  w.run(10);
  expect(linesOf(w, me)).toContain("guerrilla_won");
  expect(me.numTilesOwned()).toBeGreaterThan(2_500);
  expect(me.troops()).toBeLessThan(before * 1.2);
});

test("a peace with one invader leaves the others to rise against", async () => {
  w = await world([
    ["me", Human, 100],
    ["friend", Human, 40],
    ["foe", Human, 40],
  ]);
  const [, friend, foe] = ([me] = w.players);
  invader = friend;
  invade(60, 0, 100, 100);
  invader = foe;
  invade(70, 140, 100, 170);
  expect(w.aim(me, "guerrilla").target).toBe(friend.smallID());
  w.game.wars().sign(me, friend, w.game.ticks(), w.game.ticks() + 3000);
  expect(w.aim(me, "guerrilla")).toMatchObject({
    block: null,
    target: foe.smallID(),
  });
});
