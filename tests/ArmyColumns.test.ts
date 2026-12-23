import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { FRONTS_MOST } from "@sovnation/engine-lib/game/Balance";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { BorderGarrisonExecution } from "@sovnation/engine/execution/BorderGarrisonExecution";
import type { Column } from "@sovnation/engine/game/ArmyColumns";
import {
  ArmyField,
  armyField,
  FIELD_STEP,
} from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { setup } from "./util/Setup";
import { diffSnapshots, roundTrip } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation: a click's own soldiers (ArmyColumns), on big plains (200×200,
 * all land). "me" holds x ∈ [0,100), "enemy" the rest.
 */
let game: Game;
let me: Player;
let enemy: Player;
let field: ArmyField;
let messages: string[];

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

/** How far the armies' cells are from what their countries say they have. */
function offBook(): number {
  let worst = 0;
  for (const p of [me, enemy]) {
    const f = field.field(p);
    field.settle(p, f);
    worst = Math.max(worst, Math.abs(f.total() - f.owed - p.troops()));
    for (const a of p.outgoingAttacks()) {
      const col = a.column()!;
      worst = Math.max(worst, Math.abs(col.total() - a.troops()));
    }
  }
  return worst;
}

function run(ticks: number, each?: () => void) {
  for (let i = 0; i < ticks; i++) {
    const u = game.executeNextTick();
    for (const m of u[GameUpdateType.DisplayEvent]) messages.push(m.message);
    each?.();
  }
}

const click = (share: number, x = 99, y = 100, p = me, on = enemy) =>
  game.addExecution(
    new AttackExecution(
      p.troops() * share,
      p,
      on.id(),
      null,
      true,
      game.ref(x, y),
    ),
  );
const column = (): Column => me.outgoingAttacks()[0].column()!;

async function start(mine = 1_000_000, theirs = 3_000_000) {
  messages = [];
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
  rect(me, 0, 0, 100, 200);
  rect(enemy, 100, 0, 200, 200);
  me.addTroops(mine - me.troops());
  enemy.addTroops(theirs - enemy.troops());
  game.addExecution(new ArmyFieldExecution());
  run(20);
  field = armyField(game)!;
  game.addExecution(new BorderGarrisonExecution(me, me.troops()));
  run(150);
}

describe("a click's soldiers", () => {
  beforeEach(async () => {
    await start();
  });

  test("they leave the guard on the tick of the click, the share asked for", () => {
    const before = me.troops();
    click(0.2);
    run(1);
    run(1);
    const sent = me.outgoingAttacks()[0].troops();
    expect(sent / before).toBeCloseTo(0.2, 1);
    expect(Math.abs(before - me.troops() - sent)).toBeLessThan(before * 0.01);
    expect(offBook()).toBeLessThan(1);
  });

  test("ten clicks at 20 % take 89 % of the guard, never more than it has", () => {
    const before = me.troops();
    for (let i = 0; i < 10; i++) {
      click(0.2);
      run(1);
    }
    run(1);
    expect(me.outgoingAttacks()).toHaveLength(1);
    const left = me.troops() / before;
    expect(left).toBeGreaterThan(0.09);
    expect(left).toBeLessThan(0.13);
  });

  test("the nearest go first, and leave a fifth of theirs behind", () => {
    const f = field.field(me);
    const at = field.cellOf(game.ref(99, 100));
    const had = f.rest.get(at)!;
    const far = field.cellOf(game.ref(99, 4));
    const farHad = f.rest.get(far)!;
    click(0.1);
    run(2);
    expect(f.rest.get(at)! / had).toBeLessThan(0.35);
    expect(f.rest.get(far)! / farHad).toBeGreaterThan(0.95);
  });

  test("a second click on the same front truly adds, on the same width", () => {
    click(0.2);
    run(60);
    const wide = column().stretch.length;
    const one = me.outgoingAttacks()[0].troops();
    const more = me.troops() * 0.2;
    click(0.2, 99, 108);
    run(2);
    expect(me.outgoingAttacks()).toHaveLength(1);
    expect(me.outgoingAttacks()[0].troops() - one).toBeGreaterThan(more * 0.9);
    expect(column().stretch.length).toBe(wide);
  });

  test("only those who have arrived are at the front, and all of them in the end", () => {
    // Everyone waits far behind.
    const f = field.field(me);
    const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
    f.rest.clear();
    f.rest.set(field.cellOf(game.ref(4, 100)), total);
    click(0.2);
    run(3);
    const attack = me.outgoingAttacks()[0];
    expect(attack.atFront()).toBe(0);
    expect(attack.troops()).toBeGreaterThan(total * 0.19);
    // 96 tiles at 30 a second: a little over three seconds.
    run(20);
    expect(attack.atFront()).toBe(0);
    run(30);
    expect(column().coming()).toBeLessThan(1);
    expect(attack.atFront()).toBeGreaterThan(0);
  });

  test("the screens are told those very soldiers", () => {
    const f = field.field(me);
    const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
    f.rest.clear();
    f.rest.set(field.cellOf(game.ref(4, 100)), total);
    click(0.2);
    let seen = 0;
    for (let i = 0; i < 15; i++) {
      const u = game.executeNextTick();
      for (const news of u[GameUpdateType.ArmyField]) {
        const told = news.columns.find((c) => c.owner === me.smallID());
        if (told === undefined) continue;
        seen++;
        const col = column();
        expect(Math.abs(told.coming - col.coming())).toBeLessThan(1);
        expect(Math.abs(told.front - col.atFront())).toBeLessThan(1);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  test("six fronts at the most, and the player is told", async () => {
    // Six other countries further down the same border.
    for (let i = 0; i <= FRONTS_MOST; i++) {
      const p = game.addPlayer(
        new PlayerInfo(`n${i}`, PlayerType.Nation, null, `n${i}_id`),
      );
      rect(p, 100, i * 28, 128, i * 28 + 28);
      p.addTroops(200_000);
    }
    run(20);
    for (let i = 0; i <= FRONTS_MOST; i++) {
      click(0.05, 99, i * 28 + 14, me, game.player(`n${i}_id`));
      run(2);
    }
    expect(me.outgoingAttacks()).toHaveLength(FRONTS_MOST);
    expect(messages).toContain("events_display.attack_too_many_fronts");
  });

  test("called off: they stay where they stand, and none is lost", () => {
    click(0.3);
    run(4);
    const attack = me.outgoingAttacks()[0];
    const all = me.troops() + attack.troops();
    attack.orderRetreat();
    attack.executeRetreat();
    run(1);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(me.troops()).toBeGreaterThan(all * 0.99);
    expect(offBook()).toBeLessThan(1);
  });

  test("their way is cut: they defend the spot, and the player is told", () => {
    const f = field.field(me);
    const total = [...f.rest.values()].reduce((a, b) => a + b, 0);
    f.rest.clear();
    f.rest.set(field.cellOf(game.ref(4, 100)), total);
    click(0.3);
    run(3);
    // The enemy cuts the country in two.
    rect(enemy, 40, 0, 60, 200);
    run(FIELD_STEP * 3);
    const there = field.standingNear(me, field.cellOf(game.ref(20, 100)), 4);
    expect(there).toBeGreaterThan(total * 0.25);
    expect(messages.some((m) => /attack_(cut_off|front_gone)/.test(m))).toBe(
      true,
    );
    expect(offBook()).toBeLessThan(1);
  });

  test("the book holds through clicks, G and H", () => {
    const g = (hold: "grab" | "aim" | "drop", x: number, y: number) =>
      game.addExecution(new ArmyExecution(me, game.ref(x, y), 0, hold));
    let worst = 0;
    const watch = () => (worst = Math.max(worst, offBook()));
    for (let i = 0; i < 5; i++) {
      click(0.2, 99, 40 + 30 * i);
      click(0.1, 100, 40 + 30 * i, enemy, me);
      run(10, watch);
      g("grab", 50, 100);
      run(20, watch);
      g("aim", 80, 60);
      run(5, watch);
      g("drop", i % 2 === 0 ? 80 : 110, 60);
      run(40, watch);
      if (i === 3)
        game.addExecution(new BorderGarrisonExecution(me, me.troops()));
    }
    run(300, watch);
    // Under one soldier in 100,000.
    expect(worst).toBeLessThan(20);
  });
});

describe("a click's soldiers, saved", () => {
  test.each([15, 47, 163, 240])(
    "after %i ticks, the game goes on the same",
    async (at) => {
      await start(2_000_000, 1_000_000);
      click(0.4);
      run(1);
      click(0.1, 100, 60, enemy, me);
      run(at);
      const { restored, bytes, again } = await roundTrip(game, "big_plains");
      expect(diffSnapshots(bytes, again)).toEqual([]);
      for (let i = 0; i < 300; i++) {
        game.executeNextTick();
        restored.executeNextTick();
        if (i % 50 !== 49) continue;
        expect(
          diffSnapshots(snapshotGame(game), snapshotGame(restored)),
        ).toEqual([]);
      }
    },
  );
});
