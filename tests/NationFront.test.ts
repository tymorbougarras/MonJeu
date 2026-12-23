import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { RetreatExecution } from "@sovnation/engine/execution/RetreatExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { createGame, L } from "./core/pathfinding/_fixtures";

/**
 * Where a nation fights along a border, and when it calls an attack back.
 * With the living army on: `nation` on the left, `enemy` on the right, a
 * straight border at x = 80, 128 tiles long.
 */

const BORDER = 80;
const HEIGHT = 128;

let game: Game;
let nation: Player;
let enemy: Player;
let behavior: NationAttackBehavior;
let orders: () => unknown[];

/** The nation's troops all stand at y = `ours`, the enemy's at y = `theirs`, both by the border. */
function borderWar(
  difficulty: Difficulty,
  ours: number,
  theirs: number,
  type = PlayerType.Nation,
  troops = 200_000,
) {
  const width = 160;
  game = createGame(
    {
      width,
      height: HEIGHT,
      grid: new Array<string>(width * HEIGHT).fill(L),
    },
    { difficulty },
  );
  game.endSpawnPhase();
  game.addPlayer(
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
  );
  game.addPlayer(new PlayerInfo("enemy", type, null, "enemy_id"));
  nation = game.player("nation_id");
  enemy = game.player("enemy_id");
  game.map().forEachTile((t) => {
    (game.x(t) < BORDER ? nation : enemy).conquer(t);
  });
  nation.setTroops(200_000);
  enemy.setTroops(troops);
  game.addExecution(new ArmyFieldExecution());
  for (let i = 0; i < 20; i++) game.executeNextTick();
  stand(nation, game.ref(BORDER - 4, ours));
  stand(enemy, game.ref(BORDER + 4, theirs));

  const random = new PseudoRandom(42);
  const emoji = new NationEmojiBehavior(random, game, nation);
  behavior = new NationAttackBehavior(
    random,
    game,
    nation,
    0,
    0,
    0,
    new NationStance(random, game, nation, "conqueror"),
    emoji,
    new NationWarshipBehavior(random, game, nation, emoji),
  );
  const spy = vi.spyOn(game, "addExecution");
  orders = () => spy.mock.calls.map((c) => c[0]);
}

/** Every troop of `player` at `tile`. */
function stand(player: Player, tile: TileRef) {
  const field = armyField(game)!;
  field.deposit(player, tile, field.take(player, tile, Infinity, Infinity));
}

/** Where the last attack the nation ordered gathers. */
function front(): number {
  const attacks = orders().filter(
    (e): e is AttackExecution => e instanceof AttackExecution,
  );
  expect(attacks.length).toBeGreaterThan(0);
  const muster: TileRef | null = attacks[attacks.length - 1]["musterTile"];
  expect(muster).not.toBeNull();
  expect(game.x(muster!)).toBe(BORDER - 1);
  return game.y(muster!);
}

function attackOf(from: Player, on: Player): string | undefined {
  return from
    .outgoingAttacks()
    .find((a) => a.target() === on)
    ?.id();
}

describe("Where a nation attacks", () => {
  // The enemy's army stands half-way along the border
  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s strikes where the enemy is thin",
    (difficulty) => {
      borderWar(difficulty, 64, 64);
      stand(nation, game.ref(20, 64));
      expect(behavior.sendAttack(enemy, true)).toBe(true);
      expect(Math.abs(front() - 64)).toBeGreaterThan(20);
    },
  );

  it("Easy runs into the army that waits for it", () => {
    borderWar(Difficulty.Easy, 64, 64, PlayerType.Nation, 30_000);
    expect(behavior.sendAttack(enemy, true)).toBe(true);
    expect(Math.abs(front() - 64)).toBeLessThan(20);
  });

  it("nobody runs into an army it can't beat", () => {
    borderWar(Difficulty.Easy, 64, 64);
    expect(behavior.sendAttack(enemy, true)).toBe(false);
  });

  it.each([8, 120])(
    "strikes back where the attacker left few, not where it comes in (y = %i)",
    (y) => {
      borderWar(Difficulty.Hard, 64, y);
      game.addExecution(
        new AttackExecution(
          60_000,
          enemy,
          nation.id(),
          null,
          true,
          game.ref(BORDER - 1, y),
        ),
      );
      game.executeNextTick();
      game.executeNextTick();
      expect(attackOf(enemy, nation)).toBeDefined();
      behavior["retaliate"]();
      expect(Math.abs(front() - y)).toBeGreaterThan(20);
    },
  );

  it.each([8, 120])("pushes through the hole of its bomb (y = %i)", (y) => {
    borderWar(Difficulty.Impossible, 64, 64);
    expect(behavior.strike(enemy, game.ref(BORDER + 20, y))).toBe(true);
    expect(Math.abs(front() - y)).toBeLessThanOrEqual(16);
  });
});

describe("Sending more", () => {
  /** An attack of `sent` at y = 64, where the enemy has `held`, once it is all there. */
  function attackOn(difficulty: Difficulty, sent: number, held: number) {
    borderWar(difficulty, 64, 64, PlayerType.Nation, held);
    game.addExecution(
      new AttackExecution(
        sent,
        nation,
        enemy.id(),
        null,
        true,
        game.ref(BORDER, 64),
      ),
    );
    const field = armyField(game)!;
    for (let i = 0; i < 100; i++) {
      game.executeNextTick();
      const [col] = field.field(nation).columns;
      if (col !== undefined && col.strong >= 0 && col.coming() < sent / 100) {
        return col;
      }
    }
    throw new Error("nobody got there");
  }
  const waves = () => orders().filter((e) => e instanceof AttackExecution);

  it("Hard sends a second wave where the first is not enough, three at the most", () => {
    const col = attackOn(Difficulty.Hard, 50_000, 30_000);
    expect(col.strong).toBeGreaterThan(0.8);
    expect(col.strong).toBeLessThan(1.5);
    const before = waves().length;
    for (let i = 0; i < 10; i++) behavior["sendWaves"]();
    expect(waves().length - before).toBe(3);
    const [wave] = waves().slice(-1);
    expect(wave["startTroops"]).toBeLessThan(100_000);
  });

  it("nobody sends more where it goes well, nor Easy anywhere", () => {
    attackOn(Difficulty.Impossible, 90_000, 20_000);
    let before = waves().length;
    behavior["sendWaves"]();
    expect(waves().length).toBe(before);
    attackOn(Difficulty.Easy, 50_000, 30_000);
    before = waves().length;
    behavior["sendWaves"]();
    expect(waves().length).toBe(before);
  });
});

describe("Striking back", () => {
  it("sends no more while its answer goes well", () => {
    borderWar(Difficulty.Hard, 64, 8, PlayerType.Nation, 100_000);
    const strike = (from: Player, on: Player, y: number, troops: number) =>
      game.addExecution(
        new AttackExecution(
          troops,
          from,
          on.id(),
          null,
          true,
          game.ref(BORDER, y),
        ),
      );
    strike(enemy, nation, 8, 30_000);
    game.executeNextTick();
    game.executeNextTick();
    const sent = () =>
      nation.outgoingAttacks().reduce((sum, a) => sum + a.troops(), 0);
    expect(behavior["retaliate"]()).toBe(true);
    for (let i = 0; i < 3; i++) game.executeNextTick();
    const first = sent();
    expect(first).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) {
      expect(behavior["retaliate"]()).toBe(false);
      game.executeNextTick();
    }
    expect(sent()).toBeLessThanOrEqual(first);
  });
});

describe("Calling an attack back", () => {
  /** An attack of the nation at y = 64, down to `left` troops, the enemy's army right there. */
  function attackDownTo(left: number) {
    game.addExecution(
      new AttackExecution(
        50_000,
        nation,
        enemy.id(),
        null,
        true,
        game.ref(BORDER, 64),
      ),
    );
    game.executeNextTick();
    game.executeNextTick();
    const [attack] = nation.outgoingAttacks();
    expect(attack).toBeDefined();
    attack.setTroops(left);
    return attack;
  }
  const recalls = () =>
    orders().filter((e) => e instanceof RetreatExecution).length;

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s saves what is left of a lost attack",
    (difficulty) => {
      borderWar(difficulty, 64, 64);
      attackDownTo(1_000);
      vi.spyOn(behavior["random"], "chance").mockReturnValue(true);
      behavior["recallAttacks"]();
      expect(recalls()).toBe(1);
      const before = nation.troops();
      for (let i = 0; i < 25; i++) game.executeNextTick();
      expect(nation.outgoingAttacks()).toHaveLength(0);
      expect(nation.troops()).toBeGreaterThan(before);
    },
  );

  it("one that still can win goes on", () => {
    borderWar(Difficulty.Impossible, 64, 0);
    attackDownTo(50_000);
    behavior["recallAttacks"]();
    expect(recalls()).toBe(0);
  });

  it("comes home when its own land is about to fall", () => {
    borderWar(Difficulty.Impossible, 64, 0);
    attackDownTo(50_000);
    // A third country falls on it with more than it has left at home
    game.addPlayer(
      new PlayerInfo("third", PlayerType.Nation, null, "third_id"),
    );
    const third = game.player("third_id");
    for (let x = 0; x < 20; x++) {
      for (let y = 0; y < 20; y++) third.conquer(game.ref(x, y));
    }
    third.setTroops(300_000);
    nation.setTroops(80_000);
    const invasion = third.createAttack(nation, 100_000, null, new Set());
    expect(invasion.isActive()).toBe(true);
    behavior["recallAttacks"]();
    expect(recalls()).toBe(1);
  });
});

describe("Prey on Hard and Impossible", () => {
  it("a small neighbour dares attack an idle person, not one who fights", () => {
    borderWar(Difficulty.Hard, 64, 64, PlayerType.Human);
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(30 * 60);
    enemy.setTroops(1_000_000);
    expect(behavior["isAttackTooWeak"](100_000, enemy)).toBe(false);
    enemy.createAttack(game.terraNullius(), 1_000, null, new Set());
    expect(behavior["isAttackTooWeak"](100_000, enemy)).toBe(true);
  });
});
