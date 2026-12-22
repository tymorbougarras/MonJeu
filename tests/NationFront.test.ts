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
  enemy.setTroops(200_000);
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
  const attack = orders()
    .filter((e): e is AttackExecution => e instanceof AttackExecution)
    .at(-1);
  expect(attack).toBeDefined();
  const muster: TileRef | null = attack!["musterTile"];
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
    borderWar(Difficulty.Easy, 64, 64);
    expect(behavior.sendAttack(enemy, true)).toBe(true);
    expect(Math.abs(front() - 64)).toBeLessThan(20);
  });

  it("strikes from where its army stands when no stretch is better", () => {
    borderWar(Difficulty.Impossible, 104, 0);
    expect(behavior.sendAttack(enemy, true)).toBe(true);
    expect(Math.abs(front() - 104)).toBeLessThanOrEqual(16);
  });

  it.each([8, 120])(
    "meets the attack on it where it comes in (y = %i)",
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
          false,
        ),
      );
      game.executeNextTick();
      game.executeNextTick();
      expect(attackOf(enemy, nation)).toBeDefined();
      behavior["retaliate"]();
      expect(Math.abs(front() - y)).toBeLessThanOrEqual(16);
    },
  );

  it.each([8, 120])("pushes through the hole of its bomb (y = %i)", (y) => {
    borderWar(Difficulty.Impossible, 64, 64);
    expect(behavior.strike(enemy, game.ref(BORDER + 20, y))).toBe(true);
    expect(Math.abs(front() - y)).toBeLessThanOrEqual(16);
  });
});
