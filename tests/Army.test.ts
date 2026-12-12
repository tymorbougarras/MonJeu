import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  ARMY_FALLBACK_LOSS,
  ARMY_TILES_PER_TICK,
  ArmyExecution,
} from "@sovnation/engine/execution/ArmyExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { UseRealAttackLogic } from "./util/TestConfig";

/**
 * SovNation armies on plains (100×100, all land). The player holds the
 * square x∈[30,60), y∈[30,60); everything else is wilderness unless a test
 * gives it to an enemy.
 */
let game: Game;
let me: Player;
let enemy: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

function armies(p: Player) {
  return p.units(UnitType.Army);
}

beforeEach(async () => {
  game = await setup("plains", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
  ]);
  me = game.player("me_id");
  enemy = game.player("enemy_id");
  rect(me, 30, 30, 60, 60);
  me.addTroops(100_000);
  run(20); // past the spawn immunity
});

describe("armies", () => {
  test("an army leaves the pool and walks from the heart, never teleports", () => {
    const before = me.troops();
    game.addExecution(new ArmyExecution(me, game.ref(55, 45), 10_000));
    game.executeNextTick();
    expect(me.troops()).toBeLessThan(before - 9_000);
    const [army] = armies(me);
    expect(army.troops()).toBe(10_000);
    // Mustered near the centre of the country (45,45).
    expect(Math.abs(game.x(army.tile()) - 45)).toBeLessThanOrEqual(1);
    // Each step is one tile at most, at ARMY_TILES_PER_TICK.
    let last = army.tile();
    for (let i = 0; i < 6; i++) {
      game.executeNextTick();
      const d =
        Math.abs(game.x(army.tile()) - game.x(last)) +
        Math.abs(game.y(army.tile()) - game.y(last));
      expect(d).toBeLessThanOrEqual(1);
      last = army.tile();
    }
  });

  test("an army sent inside the country stations where it was sent", () => {
    game.addExecution(new ArmyExecution(me, game.ref(55, 45), 10_000));
    run(Math.ceil(10 / ARMY_TILES_PER_TICK) + 5);
    const [army] = armies(me);
    expect(army.tile()).toBe(game.ref(55, 45));
    expect(army.targetTile()).toBeUndefined();
  });

  test("two armies stationed close together become one", () => {
    game.addExecution(new ArmyExecution(me, game.ref(55, 45), 5_000));
    run(40);
    game.addExecution(new ArmyExecution(me, game.ref(54, 47), 5_000));
    run(40);
    const all = armies(me);
    expect(all).toHaveLength(1);
    expect(all[0].troops()).toBe(10_000);
  });

  test("an army sent to the wilderness attacks on that side only", () => {
    game.addExecution(new ArmyExecution(me, game.ref(62, 45), 20_000));
    run(Math.ceil(16 / ARMY_TILES_PER_TICK) + 40);
    expect(armies(me)).toHaveLength(0);
    let east = 0;
    let west = 0;
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) {
        if (game.owner(game.ref(x, y)) !== me) continue;
        if (x >= 60) east++;
        if (x < 30) west++;
      }
    }
    expect(east).toBeGreaterThan(0);
    expect(west).toBe(0);
  });

  test("a stationed army makes its area slower to take", async () => {
    const tilesTaken = async (withArmy: boolean) => {
      game = await setup(
        "plains",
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
      rect(me, 30, 30, 60, 60);
      rect(enemy, 60, 30, 80, 60);
      me.addTroops(100_000);
      enemy.addTroops(200_000);
      run(20);
      if (withArmy) {
        game.addExecution(new ArmyExecution(me, game.ref(58, 45), 60_000));
      } else {
        // Same pool left at home, no army.
        me.removeTroops(60_000);
      }
      run(40);
      game.addExecution(
        new AttackExecution(
          60_000,
          enemy,
          me.id(),
          null,
          true,
          game.ref(60, 45),
        ),
      );
      run(30);
      return enemy.numTilesOwned() - 600;
    };
    const without = await tilesTaken(false);
    const withArmy = await tilesTaken(true);
    expect(without).toBeGreaterThan(0);
    expect(withArmy).toBeLessThan(without);
  });

  test("an overrun army falls back to nearby land, a little weaker", () => {
    game.addExecution(new ArmyExecution(me, game.ref(45, 45), 10_000));
    run(5);
    const [army] = armies(me);
    const lost = army.tile();
    enemy.conquer(lost);
    game.executeNextTick();
    expect(armies(me)).toHaveLength(1);
    expect(army.tile()).not.toBe(lost);
    expect(game.owner(army.tile())).toBe(me);
    expect(army.troops()).toBeCloseTo(10_000 * (1 - ARMY_FALLBACK_LOSS), 0);
  });

  test("a cut-off army loses half its troops, the rest go home", () => {
    game.addExecution(new ArmyExecution(me, game.ref(45, 45), 10_000));
    run(5);
    const [army] = armies(me);
    const pool = me.troops();
    const ax = game.x(army.tile());
    const ay = game.y(army.tile());
    for (let x = ax - 13; x <= ax + 13; x++) {
      for (let y = ay - 13; y <= ay + 13; y++) enemy.conquer(game.ref(x, y));
    }
    game.executeNextTick();
    expect(armies(me)).toHaveLength(0);
    expect(me.troops()).toBeGreaterThanOrEqual(pool + 5_000);
  });
});

describe("troop conservation", () => {
  const held = () =>
    me.troops() + armies(me).reduce((s, a) => s + a.troops(), 0);

  test("sending an army never creates or loses troops", () => {
    const before = held();
    game.addExecution(new ArmyExecution(me, game.ref(55, 45), 10_000));
    game.executeNextTick();
    const [army] = armies(me);
    expect(army.troops()).toBe(10_000);
    // Only one tick of regrowth may differ, never another 10k.
    expect(Math.abs(held() - before)).toBeLessThan(2_000);
  });

  test("pressing G again and again keeps the total, and regrowth stops at the cap", () => {
    const max = game.config().maxTroops(me);
    me.addTroops(max - me.troops());
    expect(held()).toBeCloseTo(max, -1);
    for (let i = 0; i < 10; i++) {
      game.addExecution(
        new ArmyExecution(me, game.ref(55, 35 + i * 2), me.troops() * 0.3),
      );
      run(3);
    }
    run(100);
    expect(armies(me).length).toBeGreaterThan(0);
    // Armies count toward the cap: no new troops grew behind them.
    expect(held()).toBeLessThanOrEqual(max + 1);
    expect(held()).toBeGreaterThan(max * 0.99);
  });

  test("the cap counts armies on the client's rules too", () => {
    game.addExecution(new ArmyExecution(me, game.ref(55, 45), 10_000));
    game.executeNextTick();
    expect(game.config().heldTroops(me)).toBe(held());
  });
});
