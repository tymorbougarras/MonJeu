import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { ATOM_LEVELS } from "@sovnation/engine-lib/game/Balance";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "../util/Setup";
import { TestConfig } from "../util/TestConfig";

class BlastConfig extends TestConfig {
  nukeSpeed(): number {
    return 50;
  }
  nukeMagnitudes() {
    return { inner: 20, outer: 36 };
  }
}

/** SovNation: an atom bomb takes three levels off a building, an H-bomb all. */
describe("what a bomb leaves of a building", () => {
  let game: Game;
  let attacker: Player;
  let victim: Player;

  beforeEach(async () => {
    game = await setup(
      "big_plains",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("a", PlayerType.Human, null, "a"),
        new PlayerInfo("v", PlayerType.Human, null, "v"),
      ],
      undefined,
      BlastConfig,
    );
    attacker = game.player("a");
    victim = game.player("v");
    for (let x = 0; x < 200; x++) {
      for (let y = 0; y < 200; y++) {
        (x < 20 ? attacker : victim).conquer(game.ref(x, y));
      }
    }
    victim.addTroops(500_000);
    game.addExecution(
      new ArmyFieldExecution(),
      new PlayerExecution(attacker),
      new PlayerExecution(victim),
    );
    game.executeNextTick();
  });

  const build = (type: UnitType, x: number, y: number, level: number): Unit => {
    const unit = victim.buildUnit(type as UnitType.City, game.ref(x, y), {});
    for (let i = 1; i < level; i++) unit.increaseLevel();
    return unit;
  };
  const drop = (type: UnitType.AtomBomb | UnitType.HydrogenBomb) => {
    attacker.buildUnit(UnitType.MissileSilo, game.ref(1, 1), {});
    game.addExecution(
      new NukeExecution(type, attacker, game.ref(100, 100), game.ref(1, 1)),
    );
    for (let i = 0; i < 100; i++) game.executeNextTick();
  };

  it("an atom bomb takes three levels off each, and razes those that have no more", () => {
    const big = build(UnitType.City, 100, 100, ATOM_LEVELS + 4);
    const launcher = build(UnitType.SAMLauncher, 110, 100, ATOM_LEVELS + 1);
    const small = build(UnitType.Port, 90, 100, ATOM_LEVELS);
    const far = build(UnitType.Factory, 160, 100, 1);
    drop(UnitType.AtomBomb);
    expect(big.level()).toBe(4);
    expect(launcher.level()).toBe(1);
    expect(small.isActive()).toBe(false);
    expect(far.level()).toBe(1);
    // It stops for a while, on ground that is still its country's.
    expect(big.isUnderConstruction()).toBe(true);
    expect(game.owner(big.tile())).toBe(victim);
    expect(game.owner(game.ref(100, 110)).isPlayer()).toBe(false);
    // Nor does it go later, alone in the ruins.
    for (let i = 0; i < 100; i++) game.executeNextTick();
    expect(big.level()).toBe(4);
    expect(big.owner()).toBe(victim);
    drop(UnitType.AtomBomb);
    drop(UnitType.AtomBomb);
    expect(big.isActive()).toBe(false);
  });

  it("a hydrogen bomb razes whatever is there", () => {
    const big = build(UnitType.City, 100, 100, 12);
    drop(UnitType.HydrogenBomb);
    expect(big.isActive()).toBe(false);
  });
});
