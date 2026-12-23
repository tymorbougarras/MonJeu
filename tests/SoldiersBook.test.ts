import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { DonateTroopsExecution } from "@sovnation/engine/execution/DonateTroopExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { ArmyField, armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { answerPeace, offerPeace } from "@sovnation/engine/game/Peace";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation, the book of the soldiers: nobody vanishes, nobody is somewhere
 * else than where they were, and the player is told how each attack ended.
 *
 * On big plains (200×200, all land): "me" holds x,y ∈ [20,100), "enemy" the
 * strip x ∈ [100,180), "far" a few tiles in a corner, "friend" the south.
 */
let game: Game;
let me: Player;
let enemy: Player;
let friend: Player;
let field: ArmyField;
let told: { message: string; player: number | null }[];

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) {
    const u = game.executeNextTick();
    for (const e of u[GameUpdateType.DisplayEvent]) {
      told.push({ message: e.message, player: e.playerID });
    }
  }
}

const saw = (key: string) =>
  told.some((t) => t.message === `events_display.${key}`);

const attack = (from: Player, to: Player, troops: number, x: number, y = 60) =>
  game.addExecution(
    new AttackExecution(troops, from, to.id(), null, true, game.ref(x, y)),
  );

/** Soldiers of `p` within 2 cells of a tile, whatever they do. */
function around(p: Player, x: number, y: number): number {
  const f = field.field(p);
  const at = field.cellOf(game.ref(x, y));
  let n = 0;
  const add = (cells: Iterable<[number, number]>) => {
    for (const [c, m] of cells) if (field.cheb(c, at) <= 2) n += m;
  };
  add(f.rest);
  for (const o of f.orders) add(o.carried);
  for (const col of f.columns) {
    add(col.arrived);
    add(col.carried);
  }
  return n;
}

beforeEach(async () => {
  told = [];
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true, donateTroops: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
      new PlayerInfo("friend", PlayerType.Human, null, "friend_id"),
    ],
    undefined,
    UseRealAttackLogic,
  );
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  friend = game.player("friend_id");
  rect(me, 20, 20, 100, 100);
  rect(enemy, 100, 20, 180, 100);
  rect(friend, 20, 100, 100, 180);
  me.setSpawnTile(game.ref(40, 40));
  enemy.setSpawnTile(game.ref(150, 60));
  friend.setSpawnTile(game.ref(40, 150));
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
});

describe("the ceiling", () => {
  test("a friend whose army is out has no more room than what is left", () => {
    const max = game.config().maxTroops(friend);
    friend.setTroops(Math.floor(max * 0.9));
    enemy.setTroops(10_000);
    rect(enemy, 100, 100, 180, 180);
    run(5);
    attack(friend, enemy, max * 0.5, 99, 140);
    run(2);
    const out = friend.troopsSent();
    expect(out).toBeGreaterThan(max * 0.3);
    me.setTroops(Math.floor(max));
    me.createAllianceRequest(friend)!.accept();
    const before = me.troops();
    game.addExecution(new DonateTroopsExecution(me, friend.id(), max));
    run(2);
    const given = before - me.troops();
    expect(given).toBeGreaterThan(0);
    expect(given).toBeLessThan(max * 0.2);
    expect(game.config().heldTroops(friend)).toBeLessThanOrEqual(max * 1.01);
  });

  test("over it, the soldiers go home little by little", () => {
    game.addExecution(new PlayerExecution(me));
    run(2);
    const max = game.config().maxTroops(me);
    me.setTroops(Math.floor(max * 1.4));
    run(1);
    expect(me.troops()).toBeGreaterThan(max * 1.35);
    run(200);
    expect(me.troops()).toBeLessThan(max * 1.02);
    expect(me.troops()).toBeGreaterThan(max * 0.98);
  });
});

describe("an attack that doesn't leave", () => {
  test("cuts no trade", () => {
    // Nobody there to walk to that front.
    rect(friend, 160, 160, 162, 162);
    rect(enemy, 162, 160, 170, 170);
    friend.setTroops(0);
    attack(friend, enemy, 1000, 161, 161);
    run(1);
    expect(friend.outgoingAttacks()).toHaveLength(0);
    expect(saw("attack_no_troops_here")).toBe(true);
    expect(enemy.canTrade(friend)).toBe(true);
  });
});

describe("a landing", () => {
  /** `me` lands `troops` on a tile of the enemy's, all alone there. */
  const land = (troops: number, x: number, y: number) => {
    const tile = game.ref(x, y);
    me.conquer(tile);
    game.addExecution(new AttackExecution(troops, me, enemy.id(), tile, false));
    run(1);
  };

  test("that finds nobody around stays there, it doesn't join another front", () => {
    me.setTroops(100_000);
    enemy.setTroops(100_000);
    run(10);
    // Far from the enemy's land, that I touch elsewhere.
    land(50_000, 150, 150);
    run(10);
    expect(around(me, 150, 150)).toBeGreaterThan(45_000);
    expect(me.outgoingAttacks()).toHaveLength(0);
  });

  test("keeps its front apart from the one of my own border nearby", () => {
    me.setTroops(400_000);
    enemy.setTroops(400_000);
    run(10);
    land(60_000, 120, 60);
    const beach = me.outgoingAttacks()[0];
    attack(me, enemy, 100_000, 99, 60);
    run(3);
    expect(saw("attack_no_troops_here")).toBe(false);
    expect(me.outgoingAttacks()).toHaveLength(2);
    const other = me.outgoingAttacks().find((a) => a !== beach)!;
    expect(other.troops()).toBeGreaterThan(90_000);
  });

  test("that fails is thrown back into the sea", () => {
    me.setTroops(50_000);
    enemy.setTroops(4_000_000);
    run(10);
    game.addExecution(
      new ArmyExecution(enemy, game.ref(140, 60), 3_000_000, undefined),
    );
    run(100);
    const tile = game.ref(140, 60);
    land(40_000, 140, 60);
    // They fight on the beach for a while, seen by everyone…
    run(45);
    expect(game.owner(tile)).toBe(me);
    expect(me.outgoingAttacks()).toHaveLength(1);
    // …then the many take it back from the few.
    run(30);
    expect(game.owner(tile)).toBe(enemy);
    expect(saw("attack_crushed")).toBe(true);
  });
});

describe("a bomb", () => {
  test("kills the crowd under it, and hardly anyone else", () => {
    me.setTroops(400_000);
    enemy.setTroops(400_000);
    run(10);
    game.addExecution(new ArmyExecution(me, game.ref(60, 60), 0, "grab"));
    run(130);
    game.addExecution(new ArmyExecution(me, game.ref(60, 60), 0, "drop"));
    run(40);
    const crowd = around(me, 60, 60);
    const army = me.troops();
    expect(crowd).toBeGreaterThan(army * 0.8);
    game.config().nukeMagnitudes = () => ({ inner: 25, outer: 25 });
    enemy.buildUnit(UnitType.MissileSilo, game.ref(150, 60), {});
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, enemy, game.ref(60, 60)),
    );
    run(200);
    expect(game.owner(game.ref(60, 60))).not.toBe(me);
    // A few of the crowd stood beyond the blast.
    expect(around(me, 60, 60)).toBeLessThan(crowd * 0.3);
    expect(army - me.troops()).toBeGreaterThan(crowd * 0.6);
  });
});

describe("the end of an attack is told", () => {
  test("a peace: those there stay", () => {
    me.setTroops(400_000);
    enemy.setTroops(400_000);
    run(10);
    attack(me, enemy, 100_000, 99);
    run(20);
    offerPeace(game, me, enemy);
    answerPeace(game, me, enemy, true);
    run(2);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(saw("attack_front_gone")).toBe(true);
  });

  test("soldiers caught in a pocket that falls", () => {
    me.setTroops(400_000);
    rect(enemy, 104, 104, 180, 180);
    rect(me, 130, 130, 160, 160);
    run(10);
    me.addTroops(50_000);
    field.deposit(me, game.ref(145, 145), 50_000);
    run(5);
    expect(around(me, 145, 145)).toBeGreaterThan(40_000);
    rect(enemy, 130, 130, 160, 160);
    run(10);
    expect(saw("troops_trapped")).toBe(true);
  });
});

test("a cell of the front lost and taken again within one step: a restored game goes on the same", async () => {
  me.setTroops(400_000);
  enemy.setTroops(400_000);
  run(10);
  attack(me, enemy, 100_000, 99);
  run(20);
  const col = field.field(me).columns[0];
  const c = col.stretch[0];
  const mine = [...me.tiles()].filter((t) => field.cellOf(t) === c);
  for (const t of mine) enemy.conquer(t);
  attack(me, enemy, 10_000, 99);
  game.executeNextTick();
  for (const t of mine) me.conquer(t);
  const { restored: copy } = await roundTrip(game, "big_plains");
  for (let i = 0; i < 50; i++) {
    game.executeNextTick();
    copy.executeNextTick();
    expect(copy.player("me_id").troops()).toBe(me.troops());
    expect(copy.player("me_id").outgoingAttacks()[0]?.troops()).toBe(
      me.outgoingAttacks()[0]?.troops(),
    );
  }
});
