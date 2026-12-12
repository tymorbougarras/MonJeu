import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";

/**
 * SovNation single-front attacks on plains (100×100, all land):
 *
 *   y  0..40  attacker x∈[0,20)   | defender x∈[20,40)    ← north front
 *   y 40..50  third    x∈[0,40)                           ← splits the border
 *   y 50..90  attacker x∈[0,20)   | defender x∈[20,40)    ← south front
 *
 * The attacker and the defender share two border segments, cut apart by a
 * third country: an attack on one front must stay on it.
 */
function conquerRect(
  p: Player,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) p.conquer(game.ref(x, y));
  }
}

let game: Game;
let attacker: Player;
let defender: Player;

beforeEach(async () => {
  game = await setup("plains", { infiniteGold: true, instantBuild: true }, [
    new PlayerInfo("attacker", PlayerType.Human, null, "attacker_id"),
    new PlayerInfo("defender", PlayerType.Human, null, "defender_id"),
    new PlayerInfo("third", PlayerType.Human, null, "third_id"),
  ]);
  attacker = game.player("attacker_id");
  defender = game.player("defender_id");
  const third = game.player("third_id");
  conquerRect(attacker, 0, 0, 20, 40);
  conquerRect(attacker, 0, 50, 20, 90);
  conquerRect(defender, 20, 0, 40, 40);
  conquerRect(defender, 20, 50, 40, 90);
  conquerRect(third, 0, 40, 40, 50);
  attacker.addTroops(200_000);
  defender.addTroops(1_000);
  // Past the spawn immunity.
  for (let i = 0; i < 20; i++) game.executeNextTick();
});

function ownedDefenderTilesTakenIn(yFrom: number, yTo: number): number {
  let n = 0;
  for (let x = 20; x < 40; x++) {
    for (let y = yFrom; y < yTo; y++) {
      if (game.owner(game.ref(x, y)) === attacker) n++;
    }
  }
  return n;
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

describe("single-front attack", () => {
  test("a front attack advances only on the pressed border segment", () => {
    game.addExecution(
      new AttackExecution(
        20_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 10),
      ),
    );
    run(30);
    expect(ownedDefenderTilesTakenIn(0, 40)).toBeGreaterThan(0);
    expect(ownedDefenderTilesTakenIn(50, 90)).toBe(0);
  });

  test("a whole-border attack still hits every front", () => {
    game.addExecution(
      new AttackExecution(20_000, attacker, defender.id(), null, true),
    );
    run(30);
    expect(ownedDefenderTilesTakenIn(0, 40)).toBeGreaterThan(0);
    expect(ownedDefenderTilesTakenIn(50, 90)).toBeGreaterThan(0);
  });

  test("pressing the same front again reinforces it", () => {
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 10),
      ),
    );
    game.executeNextTick();
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 14),
      ),
    );
    game.executeNextTick();
    const attacks = attacker.outgoingAttacks();
    expect(attacks).toHaveLength(1);
    expect(attacks[0].frontTile()).not.toBeNull();
    expect(attacks[0].troops()).toBeGreaterThan(8_000);
  });

  test("two different fronts stay two attacks", () => {
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 10),
      ),
    );
    game.executeNextTick();
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 70),
      ),
    );
    game.executeNextTick();
    expect(attacker.outgoingAttacks()).toHaveLength(2);
    run(30);
    expect(ownedDefenderTilesTakenIn(0, 40)).toBeGreaterThan(0);
    expect(ownedDefenderTilesTakenIn(50, 90)).toBeGreaterThan(0);
  });

  test("a front press far from any shared border attacks along all of it", () => {
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(95, 95),
      ),
    );
    run(30);
    expect(ownedDefenderTilesTakenIn(0, 40)).toBeGreaterThan(0);
    expect(ownedDefenderTilesTakenIn(50, 90)).toBeGreaterThan(0);
  });

  test("stationed armies near the pressed front join with the same share", () => {
    const near = attacker.buildUnit(UnitType.Army, game.ref(15, 10), {
      troops: 10_000,
    });
    const far = attacker.buildUnit(UnitType.Army, game.ref(5, 70), {
      troops: 10_000,
    });
    const pool = attacker.troops();
    game.addExecution(
      new AttackExecution(
        pool * 0.5,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(19, 10),
      ),
    );
    game.executeNextTick();
    const [attack] = attacker.outgoingAttacks();
    expect(near.troops()).toBe(5_000);
    expect(far.troops()).toBe(10_000);
    // The pool's half plus the nearby army's half, less one tick of fighting.
    expect(attack.troops()).toBeGreaterThan(pool * 0.5 + 4_000);
  });
});

describe("opposing attacks cancel only where they meet", () => {
  test("a landing from the sea doesn't cancel against an attack elsewhere", () => {
    defender.addTroops(50_000);
    game.addExecution(
      new AttackExecution(10_000, defender, attacker.id(), null, true),
    );
    game.executeNextTick();
    expect(defender.outgoingAttacks()).toHaveLength(1);
    // A boat lands on the south front and attacks from there.
    game.addExecution(
      new AttackExecution(
        5_000,
        attacker,
        defender.id(),
        game.ref(19, 70),
        false,
      ),
    );
    game.executeNextTick();
    expect(defender.outgoingAttacks()).toHaveLength(1);
    expect(attacker.outgoingAttacks()).toHaveLength(1);
  });

  test("two fronts far apart both go on", () => {
    defender.addTroops(50_000);
    game.addExecution(
      new AttackExecution(
        10_000,
        defender,
        attacker.id(),
        null,
        true,
        game.ref(15, 10),
      ),
    );
    game.executeNextTick();
    game.addExecution(
      new AttackExecution(
        10_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(25, 70),
      ),
    );
    game.executeNextTick();
    expect(defender.outgoingAttacks()).toHaveLength(1);
    expect(attacker.outgoingAttacks()).toHaveLength(1);
  });

  test("two fronts on the same stretch cancel out", () => {
    defender.addTroops(50_000);
    game.addExecution(
      new AttackExecution(
        10_000,
        defender,
        attacker.id(),
        null,
        true,
        game.ref(15, 10),
      ),
    );
    game.executeNextTick();
    game.addExecution(
      new AttackExecution(
        4_000,
        attacker,
        defender.id(),
        null,
        true,
        game.ref(25, 10),
      ),
    );
    game.executeNextTick();
    expect(attacker.outgoingAttacks()).toHaveLength(0);
    expect(defender.outgoingAttacks()[0].troops()).toBeLessThan(10_000);
  });
});
