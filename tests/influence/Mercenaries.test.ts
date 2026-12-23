import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isMercenary } from "@sovnation/engine-api/game/Influences";
import {
  INFLUENCE_TICKS,
  MERCENARY_NOTICE_TICKS,
  mercenariesAgainst,
} from "@sovnation/engine-lib/game/InfluenceRules";
import {
  CAPTURE_CONVERSION_MAX_TICKS,
  captureConversionTicks,
} from "@sovnation/engine-lib/game/StrikeRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { StopInfluenceExecution } from "@sovnation/engine/execution/InfluenceExecution";
import { returnTroopsAt } from "@sovnation/engine/game/ArmyField";
import type { Player } from "@sovnation/engine/game/Game";
import { rageAt } from "../util/Events";
import {
  expectSameAfterSave,
  linesOf,
  shownOf,
  world,
  World,
} from "./InfluenceSetup";

/** SovNation: "Mercenaires", a grey army paid as long as it fights. */

const { Human } = PlayerType;
const LONG = INFLUENCE_TICKS.mercenaries + MERCENARY_NOTICE_TICKS;

let w: World;
let author: Player;
let prey: Player;
let other: Player;

const at = (x: number, y: number) => w.game.ref(x, y);
const gold = (p: Player) => Number(p.gold());
const army = () => w.game.players().find((p) => isMercenary(p.id()));

beforeEach(async () => {
  w = await world(
    [
      ["author", Human, 40],
      ["prey", Human, 100],
      ["other", Human, 60],
    ],
    { alive: true, troops: 600_000 },
  );
  [author, prey, other] = w.players;
  w.run(5);
});

test("they are seen coming, land on the border, and fight their way in", () => {
  const aim = w.aim(author, "mercenaries", { on: prey, tile: at(136, 100) });
  expect(aim).toMatchObject({ block: null, target: prey.smallID() });
  expect(aim.size).toBe(mercenariesAgainst(prey));
  expect(w.game.x(aim.tile!)).toBe(139);
  const before = prey.numTilesOwned();
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  expect(linesOf(w, prey)).toContain("mercenaries_on_you");
  w.run(MERCENARY_NOTICE_TICKS - 5);
  expect(prey.numTilesOwned()).toBe(before);
  w.run(60);
  const soldiers = army()!;
  expect(soldiers.type()).toBe(PlayerType.Bot);
  expect(soldiers.numTilesOwned()).toBeGreaterThan(100);
  expect(w.game.wars().atWar(author, prey)).toBe(false);
  expect(other.troops()).toBeGreaterThan(590_000);
});

test("they take gold each second, and nobody is told whose it is", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 5);
  const own = shownOf(w, author)!.own[0];
  expect(own.perSecond).toBeGreaterThan(0);
  const before = gold(author);
  const earned = gold(other);
  w.run(100);
  const drained = before - gold(author) + (gold(other) - earned);
  expect(drained).toBeGreaterThan(own.perSecond * 7);
  const seen = JSON.stringify(
    [
      w.news,
      w.lines.filter((l) => l.playerID !== author.smallID()),
      shownOf(w, prey),
      army()!.toUpdate(),
    ],
    (_key, value) => (typeof value === "bigint" ? Number(value) : value),
  );
  expect(seen).not.toContain("author");
});

test("out of gold, they leave; the land they took stays, and is empty", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 60);
  author.setGold(0n);
  w.run(11);
  expect(linesOf(w, author)).toContain("mercenaries_unpaid");
  expect(linesOf(w, prey)).toContain("mercenaries_left");
  const soldiers = army()!;
  expect(soldiers.troops()).toBe(0);
  expect(soldiers.outgoingAttacks()).toHaveLength(0);
  const land = soldiers.numTilesOwned();
  expect(land).toBeGreaterThan(100);
  // Whoever comes first: a handful of soldiers is enough.
  w.game.addExecution(
    new AttackExecution(20_000, other, soldiers.id(), null, true, at(140, 100)),
  );
  w.run(200);
  expect(soldiers.numTilesOwned()).toBeLessThan(land / 2);
  expect(other.numTilesOwned()).toBeGreaterThan(60 * 200);
});

test("the buildings they take serve nobody, even once they are gone", async () => {
  const launcher = prey.buildUnit(UnitType.SAMLauncher, at(138, 100), {});
  const city = prey.buildUnit(UnitType.City, at(138, 104), {});
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 60);
  const soldiers = army()!;
  expect([launcher.owner(), city.owner()]).toEqual([soldiers, soldiers]);
  author.setGold(0n);
  // Longer than any conquest takes to change hands.
  w.run(CAPTURE_CONVERSION_MAX_TICKS);
  expect(launcher.isUnderConstruction()).toBe(true);
  expect(city.isUnderConstruction()).toBe(true);
  await expectSameAfterSave(w, 50);
  // Back to who had it, at once; to anyone else, as after any conquest.
  prey.captureUnit(launcher);
  other.captureUnit(city);
  expect(launcher.isUnderConstruction()).toBe(false);
  expect(city.isUnderConstruction()).toBe(true);
  w.run(captureConversionTicks(1) + 1);
  expect(city.isUnderConstruction()).toBe(false);
});

test("sent away, they stop at once; only by who pays", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 20);
  const { id } = shownOf(w, author)!.own[0];
  w.game.addExecution(new StopInfluenceExecution(other, id));
  w.run(2);
  expect(w.game.influences().byID(id)).not.toBe(null);
  w.game.addExecution(new StopInfluenceExecution(author, id));
  w.run(2);
  expect(w.game.influences().byID(id)).toBe(null);
});

test("they can be beaten", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 3);
  const soldiers = army()!;
  for (let i = 0; i < 20 && soldiers.isAlive(); i++) {
    returnTroopsAt(w.game, prey, at(128, 100), 60_000, true);
    w.game.addExecution(
      new AttackExecution(
        60_000,
        prey,
        soldiers.id(),
        null,
        true,
        at(130, 100),
      ),
    );
    w.run(15);
  }
  w.run(20);
  expect(w.news.map((n) => n.event)).toEqual(["began", "broken"]);
  expect(linesOf(w, prey)).toContain("mercenaries_beaten");
  expect(linesOf(w, author)).toContain("mercenaries_lost");
});

test("two companies at once on a country, no more", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 40) });
  w.order(other, "mercenaries", { on: prey, tile: at(42, 160) });
  expect(
    w.aim(author, "mercenaries", { on: prey, tile: at(136, 100) }).block,
  ).toBe("crowded");
  w.run(MERCENARY_NOTICE_TICKS + 20);
  const armies = w.game.players().filter((p) => isMercenary(p.id()));
  expect(armies).toHaveLength(2);
});

test("not in the middle of a country", () => {
  expect(
    w.aim(author, "mercenaries", { on: prey, tile: at(90, 100) }).block,
  ).toBe("not_a_border");
});

test("a sandstorm keeps them off, then holds them where they stand", () => {
  const { game } = w;
  const order = { on: prey, tile: at(136, 100) };
  const storm = rageAt(game, WorldEventKind.Sandstorm, at(136, 100), 300);
  expect(w.aim(author, "mercenaries", order).block).toBe("closed_ground");
  storm.endAt = game.ticks();
  // Sand on the nearest spots only: they land beside it.
  const gust = rageAt(game, WorldEventKind.Sandstorm, at(139, 100), 6);
  const beside = w.aim(author, "mercenaries", order);
  expect(beside.block).toBe(null);
  expect(game.closedGround(beside.tile!)).toBe(null);
  gust.endAt = game.ticks();
  w.order(author, "mercenaries", order);
  w.run(MERCENARY_NOTICE_TICKS + 60);
  // Their landing is over, and those left hold the foothold.
  const soldiers = mercenariesAgainst(prey);
  for (const attack of [...army()!.outgoingAttacks()]) attack.delete();
  army()!.setTroops(soldiers);
  const long = rageAt(game, WorldEventKind.Sandstorm, at(136, 100), 300, 150);
  w.run(20);
  const held = army()!.numTilesOwned();
  const paid = shownOf(w, author)!.own[0].paid;
  w.run(110);
  expect(game.closedGround(at(136, 100))).not.toBe(null);
  // They neither fight, nor leave, nor cost anything.
  expect(army()!.numTilesOwned()).toBeLessThanOrEqual(held);
  expect(shownOf(w, author)!.own[0].paid).toBe(paid);
  w.run(long.endAt - game.ticks() + 30);
  expect(army()!.numTilesOwned()).toBeGreaterThan(held);
});

test("nowhere left to land: the gold is back, and nobody speaks of land", () => {
  const before = gold(author);
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  expect(gold(author)).toBeLessThan(before);
  // Somebody else takes that border during the notice.
  for (const tile of [...prey.tiles()]) {
    if (Math.abs(w.game.x(tile) - 139) < 60) other.conquer(tile);
  }
  w.run(MERCENARY_NOTICE_TICKS + 3);
  expect(army()).toBeUndefined();
  expect(gold(author)).toBeGreaterThanOrEqual(before);
  const said = [...linesOf(w, author), ...linesOf(w, prey)];
  expect(said).toContain("mercenaries_refunded");
  expect(said).toContain("mercenaries_never_came");
  expect(said).not.toContain("mercenaries_done");
  expect(said).not.toContain("mercenaries_left");
});

test("called off before they land, nobody speaks of land they took", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(20);
  const [{ id }] = shownOf(w, author)!.own;
  w.game.addExecution(new StopInfluenceExecution(author, id));
  w.run(3);
  expect(linesOf(w, prey)).toContain("mercenaries_never_came");
  const said = [...linesOf(w, author), ...linesOf(w, prey)];
  for (const key of ["refunded", "done", "left"]) {
    expect(said).not.toContain(`mercenaries_${key}`);
  }
});

test("a save in the middle of it goes on the same", async () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 30);
  await expectSameAfterSave(w, LONG);
});

test("a strike half as numerous as they are doesn't dislodge them", () => {
  w.order(author, "mercenaries", { on: prey, tile: at(136, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 10);
  const [march] = army()!.outgoingAttacks();
  const many = march.troops();
  const land = army()!.numTilesOwned();
  w.game.addExecution(
    new AttackExecution(Math.floor(many / 2), prey, army()!.id()),
  );
  w.run(30);
  // Everyone they have there fights back, those on the attack too.
  expect(march.troops()).toBeLessThan(many * 0.98);
  expect(march.troops()).toBeGreaterThan(many * 0.5);
  expect(army()!.numTilesOwned()).toBeGreaterThan(land - 10);
});

test("their landing takes a foothold, not a small country", async () => {
  w = await world(
    [
      ["author", Human, 40],
      ["prey", Human, 18],
      ["other", Human, 60],
    ],
    { alive: true, troops: 200_000 },
  );
  [author, prey, other] = w.players;
  for (const tile of [...prey.tiles()]) {
    if (Math.abs(w.game.y(tile) - 100) > 8) other.conquer(tile);
  }
  w.run(5);
  const before = prey.numTilesOwned();
  expect(before).toBe(18 * 17);
  w.order(author, "mercenaries", { on: prey, tile: at(40, 100) });
  while (army() === undefined) w.run(1);
  expect(before - prey.numTilesOwned()).toBeLessThanOrEqual(before * 0.1);
  // Behind it they fight like anyone else, against all its soldiers.
  w.run(20);
  expect(prey.isAlive()).toBe(true);
});
