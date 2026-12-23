import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { BRIDGE_BUILD_TICKS } from "@sovnation/engine-lib/game/BridgeRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationBridges } from "@sovnation/engine/execution/nation/NationBridges";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationEmp } from "@sovnation/engine/execution/nation/NationEmp";
import { isFrontOpen } from "@sovnation/engine/execution/nation/NationSeasons";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationStructureBehavior } from "@sovnation/engine/execution/nation/NationStructureBehavior";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import {
  armyField,
  LOCAL_RADIUS,
  returnTroopsAt,
  takeTroopsNear,
} from "@sovnation/engine/game/ArmyField";
import { Attack, Game, Player, Unit } from "@sovnation/engine/game/Game";
import { rageAt } from "./util/Events";
import { riverGame } from "./util/RiverMap";
import { UseRealAttackLogic } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

/**
 * SovNation: how nations use military bridges. `nation` holds the west bank
 * of a river 6 tiles wide, `foe` the east one.
 */
const AT = 100;
const EAST = AT + 6;
const LEVELS = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];

let game: Game;
let nation: Player;
let foe: Player;
/** What every roll of the dice answers. */
let lucky: boolean;

const at = (x: number, y = 48) => game.ref(x, y);
const shoresOf = (p: Player) =>
  [...p.borderTiles()].filter((t) => game.isShore(t));
const mine = () => nation.units(UnitType.MilitaryBridge);

function mind(emp: NationEmp | null = null): NationBridges {
  const random = new PseudoRandom(7);
  vi.spyOn(random, "chance").mockImplementation(() => lucky);
  return new NationBridges(random, game, nation, null, emp);
}

const throwTo = (target: Player, bridges = mind()) =>
  bridges.throwTo(target, () => ({
    ours: shoresOf(nation),
    theirs: shoresOf(target),
  }));

async function start(difficulty: Difficulty, foeType = PlayerType.Human) {
  lucky = true;
  game = await riverGame(
    { river: 6 },
    [
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("foe", foeType, null, "foe_id"),
    ],
    { ConfigClass: UseRealAttackLogic, config: { difficulty } },
  );
  nation = game.player("nation_id");
  foe = game.player("foe_id");
  for (let y = 0; y < game.height(); y++) {
    for (let x = 0; x < game.width(); x++) {
      if (game.isLand(at(x, y))) (x < AT ? nation : foe).conquer(at(x, y));
    }
  }
  nation.setSpawnTile(at(30));
  foe.setSpawnTile(at(170));
  game.addExecution(
    new ArmyFieldExecution(),
    new PlayerExecution(nation),
    new PlayerExecution(foe),
  );
  nation.setTroops(150_000);
  foe.setTroops(100_000);
  nation.addGold(3_000_000n);
  foe.addGold(3_000_000n);
  executeTicks(game, 100);
}

function build(by: Player, click: TileRef): Unit {
  game.addExecution(
    new ConstructionExecution(by, UnitType.MilitaryBridge, click),
  );
  executeTicks(game, BRIDGE_BUILD_TICKS + 5);
  return by.units(UnitType.MilitaryBridge)[0];
}

describe.each(LEVELS)("a nation of level %s", (difficulty) => {
  test("throws a bridge to the country it attacks across a river", async () => {
    await start(difficulty);
    const bridges = mind();
    expect(throwTo(foe, bridges)).toBe(true);
    executeTicks(game, 3);
    expect(mine()).toHaveLength(1);
    expect(game.owner(mine()[0].targetTile()!)).toBe(foe);
    // It waits for that one rather than send boats, or a second one.
    expect(throwTo(foe, bridges)).toBe(true);
    executeTicks(game, 3);
    expect(mine()).toHaveLength(1);
    expect(bridges.justOpenedTo()).toEqual([]);
    executeTicks(game, BRIDGE_BUILD_TICKS);
    expect(bridges.justOpenedTo()).toEqual([foe]);
    game.addExecution(new AttackExecution(20_000, nation, foe.id()));
    executeTicks(game, 3);
    expect(bridges.justOpenedTo()).toEqual([]);
  });

  test("a crossing it takes to by chance goes by a bridge too", async () => {
    await start(difficulty, PlayerType.Nation);
    const random = new PseudoRandom(3);
    vi.spyOn(random, "chance").mockImplementation(() => true);
    const emoji = new NationEmojiBehavior(random, game, nation);
    const attacks = new NationAttackBehavior(
      random,
      game,
      nation,
      0,
      0,
      0,
      new NationStance(random, game, nation),
      emoji,
      new NationWarshipBehavior(random, game, nation, emoji),
    );
    // Too wide a water for the two to count as neighbours.
    expect(nation.nearby()).not.toContain(foe);
    const boats = () => nation.units(UnitType.TransportShip);
    // It points at places by chance, some of them too far inland to land at.
    for (let i = 0; i < 20 && mine().length + boats().length === 0; i++) {
      attacks.maybeAttack(mind());
      executeTicks(game, 3);
    }
    expect(boats()).toEqual([]);
    expect(mine()).toHaveLength(1);
    expect(game.owner(mine()[0].targetTile()!)).toBe(foe);
  });

  test("sends boats when it can't pay, or against a tribe", async () => {
    await start(difficulty);
    nation.removeGold(nation.gold());
    expect(throwTo(foe)).toBe(false);
    await start(difficulty, PlayerType.Bot);
    expect(throwTo(foe)).toBe(false);
  });

  test("a coast under batteries calls for one, unless it is careless", async () => {
    await start(difficulty);
    lucky = false;
    expect(throwTo(foe)).toBe(false);
    for (const y of [10, 48, 86]) {
      game.addExecution(
        new ConstructionExecution(
          foe,
          UnitType.CoastalBattery,
          at(EAST + 1, y),
        ),
      );
    }
    executeTicks(game, 200);
    expect(throwTo(foe)).toBe(difficulty !== Difficulty.Easy);
  });

  test("has soldiers waiting where a bridge is thrown to it, unless it is careless", async () => {
    await start(difficulty);
    const field = armyField(game)!;
    const throwAt = () => {
      game.addExecution(
        new ConstructionExecution(foe, UnitType.MilitaryBridge, at(EAST)),
      );
      executeTicks(game, 2);
      const [bridge] = foe.units(UnitType.MilitaryBridge);
      const far = bridge.targetTile()!;
      expect(game.owner(far)).toBe(nation);
      return far;
    };
    const far = throwAt();
    // Its army is away: the bank lies open.
    const all = takeTroopsNear(game, nation, far, Infinity, 40);
    returnTroopsAt(game, nation, at(5, 90), all, true);
    const there = () =>
      field.restNear(nation, far, LOCAL_RADIUS) / nation.troops();
    // It looks a few times while the bridge is being built.
    for (let i = 0; i < 3; i++) {
      mind().defend();
      executeTicks(game, 30);
    }
    const after = there();
    // The army drifts back to its borders by itself: that takes longer.
    if (difficulty === Difficulty.Easy) expect(after).toBeLessThan(0.15);
    else expect(after).toBeGreaterThan(0.15);
  });

  test("closes with an EMP missile the bridge it is attacked over", async () => {
    await start(difficulty);
    const emp = new NationEmp(new PseudoRandom(1), game, nation, null);
    const close = vi.spyOn(emp, "closeBridge").mockReturnValue(true);
    const bridge = build(foe, at(AT + 5));
    const bridges = mind(emp);
    bridges.defend();
    expect(close).not.toHaveBeenCalled();
    game.addExecution(new AttackExecution(50_000, foe, nation.id()));
    executeTicks(game, 3);
    bridges.defend();
    expect(close).toHaveBeenCalledWith(bridge);
  });

  test("pulls down its bridge before a stronger enemy takes it, unless it is careless", async () => {
    await start(difficulty);
    const bridge = build(nation, at(AT));
    // Nothing is pulled down in a game's first moments.
    while (!nation.canDeleteUnit()) executeTicks(game, 10);
    const look = () => {
      mind().defend();
      executeTicks(game, 2);
      return bridge.isMarkedForDeletion();
    };
    game.wars().hostile(foe, nation, game.ticks());
    nation.setTroops(150_000);
    foe.setTroops(100_000);
    expect(look()).toBe(false);
    foe.setTroops(400_000);
    // Not while it still attacks over it.
    const attacks = vi
      .spyOn(nation, "outgoingAttacks")
      .mockReturnValue([{ target: () => foe } as unknown as Attack]);
    mind().defend();
    attacks.mockRestore();
    executeTicks(game, 2);
    expect(bridge.isMarkedForDeletion()).toBe(false);
    expect(look()).toBe(difficulty !== Difficulty.Easy);
  });
});

test("throws one over a flood, none toward a bank in the sand", async () => {
  await start(Difficulty.Hard);
  const storm = rageAt(game, WorldEventKind.Sandstorm, at(EAST), 90);
  expect(throwTo(foe)).toBe(false);
  storm.endAt = game.ticks();
  rageAt(game, WorldEventKind.Flood, at(AT), 90);
  expect(game.closedGround(at(EAST))).not.toBe(null);
  expect(throwTo(foe)).toBe(true);
  executeTicks(game, BRIDGE_BUILD_TICKS + 5);
  // The way it keeps dry is a front like another.
  const [near, far] = [mine()[0].tile(), mine()[0].targetTile()!];
  expect(isFrontOpen(game, near, far)).toBe(true);
  const y = (game.y(near) + 48) % 96;
  expect(isFrontOpen(game, at(AT - 1, y), at(EAST, y))).toBe(false);
});

test("the harder ones cross where the fewest troops wait", async () => {
  await start(Difficulty.Impossible);
  const field = armyField(game)!;
  // All of the foe's army stands by the middle of the river.
  vi.spyOn(field, "restNear").mockImplementation((_p, tile) =>
    Math.max(0, 1000 - Math.abs(game.y(tile) - 48) * 10),
  );
  expect(throwTo(foe)).toBe(true);
  executeTicks(game, 3);
  expect(Math.abs(game.y(mine()[0].tile()) - 48)).toBeGreaterThan(20);
});

test("an EMP missile of theirs really closes a bridge", async () => {
  await start(Difficulty.Impossible);
  game.addExecution(
    new ConstructionExecution(nation, UnitType.MissileSilo, at(60)),
  );
  executeTicks(game, 200);
  nation.addGold(5_000_000n);
  const bridge = build(foe, at(AT + 5));
  const emp = new NationEmp(new PseudoRandom(1), game, nation, null);
  expect(emp.closeBridge(bridge)).toBe(true);
  for (let i = 0; i < 300 && !bridge.isDisabled(); i++) game.executeNextTick();
  expect(bridge.isDisabled()).toBe(true);
});

test("the front of a post is over the bridge too, not only along the land", async () => {
  await start(Difficulty.Hard);
  const front = () =>
    (
      new NationStructureBehavior(
        new PseudoRandom(1),
        game,
        nation,
      ) as unknown as {
        borderTilesFacing(players: ReadonlySet<Player>): TileRef[];
      }
    ).borderTilesFacing(new Set([foe]));
  expect(front()).toEqual([]);
  build(nation, at(EAST));
  const bank = front();
  expect(bank.length).toBeGreaterThan(0);
  for (const t of bank) expect(game.owner(t)).toBe(nation);
});
