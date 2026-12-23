import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  GameMode,
  PlayerInfo,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  Config,
  NukeMagnitude,
} from "@sovnation/engine-lib/configuration/Config";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { MirvExecution } from "@sovnation/engine/execution/MIRVExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationEmp } from "@sovnation/engine/execution/nation/NationEmp";
import { NationNukeBehavior } from "@sovnation/engine/execution/nation/NationNukeBehavior";
import { incomingNukes } from "@sovnation/engine/execution/nation/NationNukePlanning";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { SAMLauncherExecution } from "@sovnation/engine/execution/SAMLauncherExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";

// These nations look past the grace period a person gets at the start of a
// game (NationStance.inGrace): the tests are about what comes after.
beforeEach(() => {
  vi.spyOn(NationStance.prototype, "inGrace").mockReturnValue(false);
});

class RealNukeRadiusConfig extends TestConfig {
  nukeMagnitudes(unitType: UnitType): NukeMagnitude {
    return Config.prototype.nukeMagnitudes.call(this, unitType);
  }
}

const ISLAND = { min: 130, max: 170 };

/**
 * Hard FFA on the 200x200 all-land map. The nation owns the top-left corner
 * with a silo, the human owns a 40x40 block in the bottom-right.
 */
async function setupDuel(
  withThirdPlayer = false,
  difficulty = Difficulty.Hard,
) {
  const infos = [
    new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    new PlayerInfo("human", PlayerType.Human, null, "human_id"),
  ];
  if (withThirdPlayer) {
    infos.push(new PlayerInfo("other", PlayerType.Nation, null, "other_id"));
  }
  const game = await setup(
    "big_plains",
    { difficulty },
    infos,
    undefined,
    RealNukeRadiusConfig,
  );
  const nation = game.player("nation_id");
  const human = game.player("human_id");

  conquerRect(game, nation, 0, 0, 15, 15);
  nation.buildUnit(UnitType.MissileSilo, game.ref(5, 5), {});
  // More than a MIRV and a hydrogen bomb cost, so it isn't saving up for one
  nation.addGold(40_000_000n);
  conquerRect(game, human, ISLAND.min, ISLAND.min, ISLAND.max, ISLAND.max);

  return { game, nation, human };
}

function conquerRect(
  game: Game,
  player: Player,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
) {
  for (let x = x0; x < x1; x++) {
    for (let y = y0; y < y1; y++) {
      player.conquer(game.ref(x, y));
    }
  }
}

function nukeBehavior(game: Game, nation: Player): NationNukeBehavior {
  const emojiBehavior = new NationEmojiBehavior(
    new PseudoRandom(1),
    game,
    nation,
  );
  const allianceBehavior = new NationStance(new PseudoRandom(1), game, nation);
  const attackBehavior = new NationAttackBehavior(
    new PseudoRandom(1),
    game,
    nation,
    0.5,
    0.3,
    0.2,
    allianceBehavior,
    emojiBehavior,
    new NationWarshipBehavior(new PseudoRandom(1), game, nation, emojiBehavior),
  );
  return new NationNukeBehavior(
    new PseudoRandom(2),
    game,
    nation,
    attackBehavior,
    emojiBehavior,
  );
}

function launchNukes(game: Game, nation: Player): Unit[] {
  nukeBehavior(game, nation).maybeSendNuke();
  // First tick initializes the NukeExecution, the second launches the bomb
  game.executeNextTick();
  game.executeNextTick();
  return nation.units(UnitType.AtomBomb, UnitType.HydrogenBomb);
}

function isOnIsland(game: Game, tile: TileRef): boolean {
  const [x, y] = [game.x(tile), game.y(tile)];
  return x >= ISLAND.min && x < ISLAND.max && y >= ISLAND.min && y < ISLAND.max;
}

describe("Nation nuke targeting", () => {
  // Every nation sees a leader near the win at the same moment
  it.each([
    [Difficulty.Easy, 1],
    [Difficulty.Medium, 3],
    [Difficulty.Hard, 6],
    [Difficulty.Impossible, 10],
  ])(
    "%s keeps its bomb while %i are flying at the target in FFA",
    async (difficulty, atOnce) => {
      const setupWith = async (flying: number) => {
        const { game, nation, human } = await setupDuel(true, difficulty);
        const other = game.player("other_id");
        conquerRect(game, other, 0, 60, 10, 70);
        // Room for a blast that hits nothing else, which Easy asks for
        conquerRect(game, human, 60, 60, 200, 200);
        human.buildUnit(UnitType.City, game.ref(150, 150), {});
        human.addTroops(100_000);
        nation.updateRelation(human, -100);
        // Spread out, so that none is where ours would land
        for (let i = 0; i < flying; i++) {
          other.buildUnit(UnitType.AtomBomb, game.ref(5, 65), {
            targetTile: game.ref(60 + i, 60),
            trajectory: [],
          });
        }
        return { game, nation, human };
      };
      const free = await setupWith(atOnce - 1);
      expect(launchNukes(free.game, free.nation)).toHaveLength(1);

      const full = await setupWith(atOnce);
      expect(launchNukes(full.game, full.nation)).toHaveLength(0);

      // A country attacking us gets an answer all the same
      const hit = await setupWith(atOnce);
      hit.game.addExecution(
        new AttackExecution(1000, hit.human, hit.nation.id()),
      );
      vi.spyOn(hit.nation, "incomingAttacks").mockReturnValue([
        {
          attacker: () => hit.human,
          troops: () => 100_000,
          isActive: () => true,
          retreating: () => false,
        } as never,
      ]);
      expect(launchNukes(hit.game, hit.nation)).toHaveLength(1);
    },
  );

  // Tiles: the target's, free land, a tribe's, another nation's, ours
  it.each([
    [Difficulty.Easy, [true, false, false, false, false]],
    [Difficulty.Medium, [true, true, true, false, false]],
    [Difficulty.Hard, [true, true, true, true, false]],
  ])(
    "%s lets a blast reach the target's land, free land, a tribe's, another nation's, ours: %j",
    async (difficulty, valid) => {
      const { game, nation, human } = await setupDuel(true, difficulty);
      const tribe = game.addPlayer(
        new PlayerInfo("tribe", PlayerType.Bot, null, "tribe_id"),
      );
      tribe.conquer(game.ref(100, 100));
      game.player("other_id").conquer(game.ref(100, 101));
      const tiles = [
        game.ref(150, 150),
        game.ref(100, 50),
        game.ref(100, 100),
        game.ref(100, 101),
        game.ref(5, 5),
      ];
      const behavior = nukeBehavior(game, nation);
      expect(tiles.map((t) => behavior["isValidNukeTile"](t, human))).toEqual(
        valid,
      );
    },
  );

  /** The nation hates `victim`, who holds most of the map with a city in its middle. */
  async function setupRich(difficulty: Difficulty, victim: string) {
    const { game, nation, human } = await setupDuel(true, difficulty);
    const other = game.player("other_id");
    const target = game.player(victim);
    conquerRect(game, target, 60, 60, 200, 200);
    target.buildUnit(UnitType.City, game.ref(130, 130), {});
    target.addTroops(100_000);
    nation.updateRelation(target, -100);
    return { game, nation, human, other };
  }

  it.each([
    [Difficulty.Easy, "other_id", UnitType.HydrogenBomb],
    [Difficulty.Easy, "human_id", UnitType.AtomBomb],
    [Difficulty.Medium, "human_id", UnitType.HydrogenBomb],
  ])(
    "%s, rich enough for a hydrogen bomb, sends %s a %s",
    async (difficulty, victim, bomb) => {
      const { game, nation } = await setupRich(difficulty, victim);
      expect(launchNukes(game, nation).map((n) => n.type())).toEqual([bomb]);
    },
  );

  it("Easy answers with a hydrogen bomb the person who attacks it", async () => {
    const { game, nation, human } = await setupRich(
      Difficulty.Easy,
      "human_id",
    );
    vi.spyOn(nation, "incomingAttacks").mockReturnValue([
      {
        attacker: () => human,
        troops: () => 100_000,
        isActive: () => true,
        retreating: () => false,
      } as never,
    ]);
    expect(launchNukes(game, nation).map((n) => n.type())).toEqual([
      UnitType.HydrogenBomb,
    ]);
  });

  // The rim of the blast lies 74 tiles around the city, on column 60 at the least
  it.each([
    [Difficulty.Easy, 65, UnitType.HydrogenBomb],
    [Difficulty.Easy, 160, undefined],
    [Difficulty.Medium, 65, UnitType.HydrogenBomb],
    [Difficulty.Medium, 160, undefined],
  ])(
    "%s lets a hydrogen blast brush a third country, up to column %i: %s",
    async (difficulty, edge, bomb) => {
      const { game, nation, human, other } = await setupRich(
        difficulty,
        "other_id",
      );
      conquerRect(game, human, 50, 0, edge, 200);
      expect(launchNukes(game, nation)[0]?.type()).toBe(bomb);
      expect(other.isAlive()).toBe(true);
    },
  );

  it("uses an atom bomb instead of a hydrogen bomb on a small island", async () => {
    const { game, nation, human } = await setupDuel();
    game.map().forEachTile((tile) => {
      if (!game.hasOwner(tile)) game.setWater(tile);
    });

    const nukes = launchNukes(game, nation);

    expect(nukes).toHaveLength(1);
    expect(nukes[0].type()).toBe(UnitType.AtomBomb);
    expect(game.owner(nukes[0].targetTile()!)).toBe(human);
  });

  it("does not nuke land that is mostly fallout already", async () => {
    const { game, nation, human } = await setupDuel();
    // Leave the human a 4-tile rim around a fallout crater
    for (let x = ISLAND.min + 4; x < ISLAND.max - 4; x++) {
      for (let y = ISLAND.min + 4; y < ISLAND.max - 4; y++) {
        const tile = game.ref(x, y);
        human.relinquish(tile);
        game.setFallout(tile, true);
      }
    }

    expect(launchNukes(game, nation)).toHaveLength(0);
  });

  it("does not nuke a spot where another player's nuke is already landing", async () => {
    const { game, nation, human } = await setupDuel(true);
    const other = game.player("other_id");
    conquerRect(game, other, 0, 185, 15, 200);
    // Hostile, so the nation picks the human as its target among three players
    nation.updateRelation(human, -100);
    other.buildUnit(UnitType.HydrogenBomb, game.ref(5, 190), {
      targetTile: game.ref(150, 150),
      trajectory: [],
    });

    expect(launchNukes(game, nation)).toHaveLength(0);
  });

  it("counts a MIRV once from its launch on, before and after its unit exists", async () => {
    const { game, nation } = await setupDuel();
    const target = game.ref(150, 150);
    game.addExecution(new MirvExecution(nation, target));
    for (let tick = 0; tick < 3; tick++) {
      expect(incomingNukes(game)).toEqual([
        { owner: nation, tile: target, type: UnitType.MIRV },
      ]);
      game.executeNextTick();
    }
    expect(nation.units(UnitType.MIRV)).toHaveLength(1);
  });

  it.each([false, true])(
    "nukes back a player whose bomb is flying at it (bomb in flight: %s)",
    async (bombInFlight) => {
      const { game, nation, human } = await setupDuel(true);
      const other = game.player("other_id");
      conquerRect(game, other, 20, 150, 60, 190);
      nation.updateRelation(other, -100);
      if (bombInFlight) {
        human.buildUnit(UnitType.HydrogenBomb, game.ref(150, 150), {
          targetTile: game.ref(5, 5),
          trajectory: [],
        });
      }

      const nukes = launchNukes(game, nation);
      expect(nukes).toHaveLength(1);
      expect(game.owner(nukes[0].targetTile()!)).toBe(
        bombInFlight ? human : other,
      );
    },
  );

  it.each([
    [false, 1],
    [true, 0],
  ])(
    "hits a third player around the target unless allied with them (allied: %s)",
    async (allied, expectedNukes) => {
      const { game, nation, human } = await setupDuel(true);
      const other = game.player("other_id");
      for (let x = 100; x < 200; x++) {
        for (let y = 100; y < 200; y++) {
          const tile = game.ref(x, y);
          if (game.owner(tile) !== human) other.conquer(tile);
        }
      }
      nation.updateRelation(human, -100);
      if (allied) nation.createAllianceRequest(other)?.accept();

      const nukes = launchNukes(game, nation);
      expect(nukes).toHaveLength(expectedNukes);
      for (const nuke of nukes) {
        expect(game.owner(nuke.targetTile()!)).toBe(human);
      }
    },
  );

  it.each(["own", "allied"])(
    "never nukes an %s enclave inside the target's land",
    async (enclave) => {
      const { game, nation, human } = await setupDuel(true);
      const other = game.player("other_id");
      conquerRect(game, other, 0, 185, 15, 200);
      nation.updateRelation(human, -100);
      if (enclave === "allied") nation.createAllianceRequest(other)?.accept();
      const enclaveOwner = enclave === "own" ? nation : other;
      conquerRect(game, enclaveOwner, 149, 149, 151, 151);

      expect(launchNukes(game, nation)).toHaveLength(0);
    },
  );

  it("nukes the same spot when no other nuke is landing there", async () => {
    const { game, nation, human } = await setupDuel(true);
    conquerRect(game, game.player("other_id"), 0, 185, 15, 200);
    nation.updateRelation(human, -100);

    const nukes = launchNukes(game, nation);
    expect(nukes).toHaveLength(1);
    expect(isOnIsland(game, nukes[0].targetTile()!)).toBe(true);
  });

  // Our 15x15 corner is 120 tiles from (100, 100), out of a hydrogen bomb's 100-tile blast,
  // but on the edge of the blast's bounding square
  it("picks a hydrogen bomb spot whose blast misses our land diagonally", async () => {
    const { game, nation, human } = await setupDuel();
    game.map().forEachTile((tile) => {
      if (game.owner(tile) !== nation) human.conquer(tile);
    });
    const target = game.ref(100, 100);
    human.buildUnit(UnitType.City, target, {});

    const tile = nukeBehavior(game, nation)["findBestNukeTile"](
      UnitType.HydrogenBomb,
      human,
      new Set([target]),
      nation.units(UnitType.MissileSilo),
      human.units(UnitType.City),
      false,
      incomingNukes(game),
    );
    expect(tile).toBe(target);
  });
});

describe("Nation nuke targets in team games", () => {
  it("Hard: nukes the most built-up player of the biggest other team", async () => {
    // Columns: our team holds half the map, the "wide"/"built" team 30%, "third" 20%
    const stripes: [string, number][] = [
      ["nation", 50],
      ["mate", 100],
      ["wide", 150],
      ["built", 160],
      ["third", 200],
    ];
    const teams: Record<string, number> = {
      nation: 0,
      mate: 0,
      wide: 1,
      built: 1,
      third: 2,
    };
    const game = await setup(
      "big_plains",
      { difficulty: Difficulty.Hard, gameMode: GameMode.Team, playerTeams: 3 },
      stripes.map(
        ([id]) =>
          new PlayerInfo(
            id,
            id === "nation" ? PlayerType.Nation : PlayerType.Human,
            null,
            id,
            false,
            null,
            [],
            teams[id],
          ),
      ),
    );
    game.map().forEachTile((tile) => {
      const [id] = stripes.find(([, end]) => game.x(tile) < end)!;
      game.player(id).conquer(tile);
    });
    const city = (id: string, x: number, level: number) => {
      const unit = game
        .player(id)
        .buildUnit(UnitType.City, game.ref(x, 10), {});
      for (let l = 1; l < level; l++) unit.increaseLevel();
    };
    city("built", 155, 2);
    // More structure levels, but on the smaller team
    city("third", 180, 5);
    const nation = game.player("nation");
    nation.setTroops(1_000_000);

    expect(nukeBehavior(game, nation).findBestNukeTarget()).toBe(
      game.player("built"),
    );
  });

  it("Hard: passes over the tribes' team, even when it holds the most land", async () => {
    const stripes: [string, number][] = [
      ["nation", 30],
      ["tribe", 150],
      ["enemy", 200],
    ];
    const game = await setup(
      "big_plains",
      { difficulty: Difficulty.Hard, gameMode: GameMode.Team, playerTeams: 2 },
      [
        new PlayerInfo(
          "nation",
          PlayerType.Nation,
          null,
          "nation",
          false,
          null,
          [],
          0,
        ),
        new PlayerInfo(
          "enemy",
          PlayerType.Human,
          null,
          "enemy",
          false,
          null,
          [],
          1,
        ),
      ],
    );
    // Added like the bot spawner does, which puts it on the tribes' team
    game.addPlayer(new PlayerInfo("tribe", PlayerType.Bot, null, "tribe"));
    game.map().forEachTile((tile) => {
      const [id] = stripes.find(([, end]) => game.x(tile) < end)!;
      game.player(id).conquer(tile);
    });
    game.player("enemy").buildUnit(UnitType.City, game.ref(180, 10), {});
    const nation = game.player("nation");
    nation.setTroops(1_000_000);

    expect(nukeBehavior(game, nation).findBestNukeTarget()?.id()).toBe("enemy");
  });

  // Columns: our 20 tiles, our teammate's 40, then the enemy. A hydrogen bomb on (114, 100)
  // reaches 20 tiles into the teammate's land and stops 20 short of ours.
  it.each([
    ["hits a teammate's land, as a human may", null, true],
    ["spares a teammate's structure, as a human must", false, false],
    ["spares a teammate's structure under construction", true, false],
  ])("Hard %s", async (_, mateCityUnfinished, nukes) => {
    const ids = ["nation", "mate", "enemy"];
    const game = await setup(
      "big_plains",
      { difficulty: Difficulty.Hard, gameMode: GameMode.Team, playerTeams: 2 },
      ids.map(
        (id, i) =>
          new PlayerInfo(
            id,
            id === "nation" ? PlayerType.Nation : PlayerType.Human,
            null,
            id,
            false,
            null,
            [],
            i < 2 ? 0 : 1,
          ),
      ),
      undefined,
      RealNukeRadiusConfig,
    );
    game.map().forEachTile((tile) => {
      const x = game.x(tile);
      game.player(x < 20 ? "nation" : x < 60 ? "mate" : "enemy").conquer(tile);
    });
    const nation = game.player("nation");
    const enemy = game.player("enemy");
    nation.buildUnit(UnitType.MissileSilo, game.ref(5, 5), {});
    nation.addGold(40_000_000n);
    const target = game.ref(114, 100);
    enemy.buildUnit(UnitType.City, target, {});
    if (mateCityUnfinished !== null) {
      game
        .player("mate")
        .buildUnit(UnitType.City, game.ref(50, 100), {})
        .setUnderConstruction(mateCityUnfinished);
    }

    const tile = nukeBehavior(game, nation)["findBestNukeTile"](
      UnitType.HydrogenBomb,
      enemy,
      new Set([target]),
      nation.units(UnitType.MissileSilo),
      enemy.units(UnitType.City),
      false,
      incomingNukes(game),
    );
    expect(tile).toBe(nukes ? target : null);
  });

  // A bomb only exists from its execution's first tick, the tick after its launch
  it.each([0, 1])(
    "Hard: a teammate launching %i tick(s) after us doesn't hit the same spot",
    async (ticksBetween) => {
      const ids = ["first", "second", "enemy"];
      const game = await setup(
        "big_plains",
        {
          difficulty: Difficulty.Hard,
          gameMode: GameMode.Team,
          playerTeams: 2,
        },
        ids.map(
          (id, i) =>
            new PlayerInfo(
              id,
              id === "enemy" ? PlayerType.Human : PlayerType.Nation,
              null,
              id,
              false,
              null,
              [],
              i < 2 ? 0 : 1,
            ),
        ),
      );
      const [first, second, enemy] = ids.map((id) => game.player(id));
      conquerRect(game, first, 0, 0, 20, 20);
      conquerRect(game, second, 0, 180, 20, 200);
      conquerRect(game, enemy, 100, 0, 200, 200);
      // Its value draws both nations' bombs
      enemy.buildUnit(UnitType.City, game.ref(150, 100), {});
      for (const [nation, y] of [
        [first, 5],
        [second, 190],
      ] as const) {
        nation.buildUnit(UnitType.MissileSilo, game.ref(5, y), {});
        nation.addGold(40_000_000n);
      }

      nukeBehavior(game, first).maybeSendNuke();
      for (let t = 0; t < ticksBetween; t++) game.executeNextTick();
      nukeBehavior(game, second).maybeSendNuke();
      game.executeNextTick();
      game.executeNextTick();

      const [a, b] = [first, second].map((nation) => {
        const nukes = nation.units(UnitType.AtomBomb, UnitType.HydrogenBomb);
        expect(nukes).toHaveLength(1);
        return nukes[0];
      });
      const innerSum =
        game.config().nukeMagnitudes(a.type()).inner +
        game.config().nukeMagnitudes(b.type()).inner;
      expect(
        game.euclideanDistSquared(a.targetTile()!, b.targetTile()!),
      ).toBeGreaterThan(innerSum * innerSum);
    },
  );

  // The raider attacks our teammate; "other", its built-up teammate, is the strongest-team pick
  async function setupRaid(mateTroops: number) {
    const ids = ["nation", "mate", "raider", "other"];
    const game = await setup(
      "big_plains",
      {
        difficulty: Difficulty.Hard,
        gameMode: GameMode.Team,
        playerTeams: 2,
      },
      ids.map(
        (id, i) =>
          new PlayerInfo(
            id,
            id === "nation" ? PlayerType.Nation : PlayerType.Human,
            null,
            id,
            false,
            null,
            [],
            i < 2 ? 0 : 1,
          ),
      ),
    );
    const [nation, mate, raider, other] = ids.map((id) => game.player(id));
    conquerRect(game, nation, 0, 0, 20, 20);
    conquerRect(game, mate, 0, 140, 60, 200);
    conquerRect(game, raider, 60, 140, 80, 200);
    conquerRect(game, other, 120, 0, 200, 120);
    other.buildUnit(UnitType.City, game.ref(160, 60), {});
    nation.buildUnit(UnitType.MissileSilo, game.ref(5, 5), {});
    nation.addGold(40_000_000n);
    nation.setTroops(1_000_000);
    mate.addTroops(mateTroops);
    raider.addTroops(100_000);
    game.addExecution(new AttackExecution(50_000, raider, mate.id()));
    game.executeNextTick();
    expect(mate.incomingAttacks()).toHaveLength(1);
    return { game, nation, mate, raider };
  }

  it.each([
    [2, 0, "raider"],
    [3, 0, "other"],
    [3, 3, "raider"],
  ])(
    "Hard: with %i atom bombs flying at a teammate's raider and %i at its teammate, nukes the %s",
    async (raiderBombs, otherBombs, expected) => {
      const { game, nation, mate } = await setupRaid(100_000);

      const bomb = (target: TileRef) =>
        mate.buildUnit(UnitType.AtomBomb, game.ref(10, 150), {
          targetTile: target,
          trajectory: [],
        });
      for (let i = 0; i < raiderBombs; i++) bomb(game.ref(70, 145 + i * 20));
      for (let i = 0; i < otherBombs; i++) bomb(game.ref(140 + i * 20, 20));

      const nukes = launchNukes(game, nation);
      expect(nukes).toHaveLength(1);
      expect(game.owner(nukes[0].targetTile()!)).toBe(game.player(expected));
    },
  );

  it("Hard: backs up a teammate even against a raider with a tenth of its army", async () => {
    const { game, nation, raider } = await setupRaid(1_000_000);

    expect(nukeBehavior(game, nation).findBestNukeTarget()).toBe(raider);
  });
});

describe("A bomb behind the EMP missiles that open its way", () => {
  class RealRangesConfig extends RealNukeRadiusConfig {
    samRange(level: number): number {
      return EngineConfig.prototype.samRange.call(this, level);
    }
    maxSamRange(): number {
      return EngineConfig.prototype.maxSamRange.call(this);
    }
    nukeSpeed(unitType: UnitType): number {
      return EngineConfig.prototype.nukeSpeed.call(this, unitType);
    }
    defaultNukeTargetableRange(): number {
      return EngineConfig.prototype.defaultNukeTargetableRange.call(this);
    }
    defaultSamMissileSpeed(): number {
      return EngineConfig.prototype.defaultSamMissileSpeed.call(this);
    }
  }

  it("Medium: leaves late enough to find the launcher switched off", async () => {
    const game = await setup(
      "big_plains",
      {
        difficulty: Difficulty.Medium,
        disabledUnits: [UnitType.HydrogenBomb],
      },
      [
        new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
        new PlayerInfo("enemy", PlayerType.Nation, null, "enemy_id"),
      ],
      undefined,
      RealRangesConfig,
    );
    const nation = game.player("nation_id");
    const enemy = game.player("enemy_id");
    conquerRect(game, nation, 0, 0, 60, 200);
    conquerRect(game, enemy, 90, 0, 200, 200);
    nation.buildUnit(UnitType.MissileSilo, game.ref(40, 100), {});
    for (const y of [90, 110]) {
      nation.buildUnit(UnitType.City, game.ref(55, y), {});
    }
    nation.addGold(40_000_000n);
    nation.addTroops(100_000);
    enemy.addTroops(100_000);
    // Its range covers the city, too far away for a nation of Medium to mind it
    const samTile = game.ref(102, 100);
    const sam = enemy.buildUnit(UnitType.SAMLauncher, samTile, {});
    game.addExecution(new SAMLauncherExecution(enemy, null, sam));
    const city = enemy.buildUnit(UnitType.City, game.ref(158, 100), {});
    nation.updateRelation(enemy, -100);

    const behavior = nukeBehavior(game, nation);
    behavior.maybeSendNuke(
      new NationEmp(new PseudoRandom(1), game, nation, null),
    );
    let landed = false;
    for (let i = 0; i < 120 && !landed; i++) {
      game.executeNextTick();
      landed = !city.isActive();
    }
    expect(landed).toBe(true);
    expect(sam.isDisabled()).toBe(true);
  });
});

describe("Nuke tile scores around SAMs", () => {
  // The nation's silo sits in the top-left corner, the human holds the bottom-right quarter
  async function setupScore(difficulty: Difficulty) {
    const game = await setup(
      "big_plains",
      { difficulty },
      [
        new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
        new PlayerInfo("human", PlayerType.Human, null, "human_id"),
      ],
      undefined,
      RealNukeRadiusConfig,
    );
    const nation = game.player("nation_id");
    const human = game.player("human_id");
    conquerRect(game, nation, 0, 0, 15, 15);
    nation.buildUnit(UnitType.MissileSilo, game.ref(5, 5), {});
    conquerRect(game, human, 100, 100, 200, 200);
    const score = (
      tile: TileRef,
      nukeType: UnitType.AtomBomb | UnitType.HydrogenBomb,
    ): number =>
      nukeBehavior(game, nation)["nukeTileScore"](
        tile,
        nation.units(UnitType.MissileSilo),
        human.units(),
        nukeType,
      );
    return { game, human, score };
  }

  it("Medium won't nuke a city within 50 tiles of a SAM", async () => {
    const { game, human, score } = await setupScore(Difficulty.Medium);
    const target = game.ref(120, 120);
    human.buildUnit(UnitType.City, target, {});
    expect(score(target, UnitType.AtomBomb)).toBeGreaterThan(0);

    human.buildUnit(UnitType.SAMLauncher, game.ref(190, 190), {});
    expect(score(target, UnitType.AtomBomb)).toBeGreaterThan(0);
    human.buildUnit(UnitType.SAMLauncher, game.ref(130, 120), {});
    expect(score(target, UnitType.AtomBomb)).toBe(-1);
  });

  it("every building but a launcher is worth a bomb, a silo most of all", async () => {
    const { game, human, score } = await setupScore(Difficulty.Impossible);
    const worth = (type: UnitType) => {
      const unit = human.buildUnit(
        type as UnitType.City,
        game.ref(150, 150),
        {},
        true,
      );
      const value = score(game.ref(150, 150), UnitType.AtomBomb);
      unit.delete(false);
      return value;
    };
    const order = [
      UnitType.MissileSilo,
      UnitType.Airport,
      UnitType.City,
      UnitType.UraniumMine,
      UnitType.Port,
      UnitType.Farm,
      UnitType.DefensePost,
      UnitType.SAMLauncher,
    ].map(worth);
    expect(order).toEqual([...order].sort((a, b) => b - a));
    expect(new Set(order).size).toBe(order.length);
    const worthless = Structures.types.filter((type) => worth(type) <= 0);
    expect(worthless).toEqual([UnitType.SAMLauncher]);
  });

  // The bomb takes about 45 ticks from the nation's corner at the test config's speed
  it.each([
    ["not built yet", true, (sam: Unit) => sam.setUnderConstruction(true)],
    ["switched off for a while", true, (sam: Unit) => sam.disable(300)],
    ["back before the bomb lands", false, (sam: Unit) => sam.disable(20)],
  ])("Medium nukes a city near a SAM %s: %s", async (_, nukes, stop) => {
    const { game, human, score } = await setupScore(Difficulty.Medium);
    const target = game.ref(120, 120);
    human.buildUnit(UnitType.City, target, {});
    const sam = human.buildUnit(UnitType.SAMLauncher, game.ref(130, 120), {});
    stop(sam);
    expect(score(target, UnitType.AtomBomb) > 0).toBe(nukes);
  });

  // The test config gives SAMs a 20-tile range, a hydrogen bomb blasts 100 tiles wide
  it.each([
    [1, 50, true],
    [1, 10, false],
    [5, 50, false],
  ])(
    "Impossible values a hydrogen bomb on a level %i SAM %i tiles away: %s",
    async (level, distance, valued) => {
      const { game, human, score } = await setupScore(Difficulty.Impossible);
      const sam = human.buildUnit(
        UnitType.SAMLauncher,
        game.ref(130 + distance, 150),
        {},
      );
      for (let l = 1; l < level; l++) sam.increaseLevel();
      const value = score(game.ref(130, 150), UnitType.HydrogenBomb);
      if (valued) {
        expect(value).toBeGreaterThan(0);
      } else {
        expect(value).toBeLessThanOrEqual(0);
      }
    },
  );
});
