import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import type { ArmyHold } from "@sovnation/engine-api/Schemas";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ArmyField, armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation: what one sees of an army is that army. Every soldier of the
 * figures stands or walks in one cell of the map, goes from one to the next
 * without ever jumping, and weighs in the battle there and nowhere else.
 *
 * On big plains (200×200, all land): "me" holds x,y ∈ [20,120), "enemy" the
 * strip x ∈ [120,190).
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

const hold = (p: Player, x: number, y: number, how: ArmyHold) =>
  game.addExecution(new ArmyExecution(p, game.ref(x, y), 0, how));

const attack = (from: Player, to: Player, troops: number, front: TileRef) =>
  game.addExecution(
    new AttackExecution(troops, from, to.id(), null, true, front),
  );

/** Everyone of `p` on land, by cell: guards, crowds, columns. */
function standing(p: Player): Map<number, number> {
  const f = field.field(p);
  const at = new Map<number, number>();
  const add = (cells: ReadonlyMap<number, number>) => {
    for (const [c, m] of cells) at.set(c, (at.get(c) ?? 0) + m);
  };
  add(new Map(f.rest));
  for (const o of f.orders) add(o.carried);
  for (const col of f.columns) {
    add(col.arrived);
    add(col.carried);
  }
  return at;
}

const sum = (at: ReadonlyMap<number, number>) =>
  [...at.values()].reduce((a, b) => a + b, 0);

const taken = (by: Player, x0: number, x1: number) => {
  let n = 0;
  for (let x = x0; x < x1; x++) {
    for (let y = 20; y < 120; y++) {
      if (game.owner(game.ref(x, y)) === by) n++;
    }
  }
  return n;
};

/**
 * Runs the game and checks, tick by tick, that nobody appears where nobody
 * stood nearby, and that the figures and the map say the same.
 */
function watch(ticks: number, p: Player, each?: () => void) {
  let before = standing(p);
  for (let i = 0; i < ticks; i++) {
    const was = p.troops() + abroad(p);
    game.executeNextTick();
    const now = standing(p);
    // The recruits of this tick may turn up anywhere.
    const fresh = Math.max(0, p.troops() + abroad(p) - was);
    for (const [c, m] of now) {
      // The field walks every fifth tick, two cells at most.
      let could = 0;
      field.forCellsAround(c, 2, (n) => (could += before.get(n) ?? 0));
      expect(m).toBeLessThanOrEqual(could * 1.001 + fresh + 200);
    }
    const army = p.troops() + abroad(p);
    expect(Math.abs(sum(now) - army)).toBeLessThan(army * 0.02 + 50);
    before = now;
    each?.();
  }
}

/** Those of its attacks. */
const abroad = (p: Player) =>
  p.outgoingAttacks().reduce((s, a) => s + a.troops(), 0);

async function begin() {
  game = await setup(
    "big_plains",
    { infiniteGold: true, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
    ],
    undefined,
    UseRealAttackLogic,
  );
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 20, 20, 120, 120);
  me.setSpawnTile(game.ref(28, 28));
  rect(enemy, 120, 20, 190, 120);
  enemy.setSpawnTile(game.ref(150, 70));
  me.addTroops(1_000_000);
  enemy.addTroops(1_000_000);
  game.addExecution(new ArmyFieldExecution());
  for (let i = 0; i < 20; i++) game.executeNextTick();
  field = armyField(game)!;
}

beforeEach(begin);

describe("every soldier is somewhere, and walks there", () => {
  test("G held, moved about, let go, then home again", () => {
    hold(me, 100, 70, "grab");
    watch(60, me);
    // The crowd follows the cursor on foot, it doesn't fly to it.
    hold(me, 40, 40, "aim");
    watch(40, me);
    hold(me, 40, 40, "drop");
    watch(120, me);
    hold(me, 40, 40, "cancel");
    watch(40, me);
  });

  test("an attack, a second click on it, and G let go over the enemy", () => {
    attack(me, enemy, 150_000, game.ref(119, 70));
    watch(20, me);
    attack(me, enemy, 150_000, game.ref(119, 70));
    watch(30, me);
    hold(me, 60, 100, "grab");
    watch(20, me);
    hold(me, 140, 100, "drop");
    watch(80, me);
  });
});

describe("G takes real soldiers away", () => {
  /** What the enemy takes of my land in 20 s at (120, 70), after `first`. */
  const raid = (first: () => void) => {
    first();
    for (let i = 0; i < 130; i++) game.executeNextTick();
    attack(enemy, me, 250_000, game.ref(120, 70));
    for (let i = 0; i < 200; i++) game.executeNextTick();
    return taken(enemy, 20, 120);
  };

  test("the border they left falls, where it nearly held with them", async () => {
    const held = raid(() => {});
    await begin();
    const emptied = raid(() => hold(me, 30, 30, "grab"));
    expect(held).toBeLessThan(60);
    expect(emptied).toBeGreaterThan(5 * held);
    expect(emptied).toBeGreaterThan(200);
  });

  test("where the crowd stands, nobody gets through", () => {
    expect(raid(() => hold(me, 112, 70, "grab"))).toBe(0);
    // It is there for the counting, too: hardly any of them died.
    expect(me.troops()).toBeGreaterThan(900_000);
  });
});

test("the guard's men leave a crowded cell, also where G put a crowd", () => {
  const f = field.field(me);
  const at = field.cellOf(game.ref(118, 70));
  const free = (c: number) => (f.rest.get(c) ?? 0) - (f.stay.get(c) ?? 0);
  // A crowd of G's stands in one cell of the border, and some of the guard
  // come upon it.
  f.rest.set(at, f.rest.get(at)! + 260_000);
  f.stay.set(at, 200_000);
  me.addTroops(260_000);
  const before = free(at) - 60_000;
  watch(200, me);
  expect(free(at)).toBeLessThan(before + 20_000);
  // G's own stay where it put them.
  expect(f.stay.get(at)).toBeCloseTo(200_000, 0);
});
