import {
  Difficulty,
  GameMode,
  GameType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameConfig } from "@sovnation/engine-api/Schemas";
import { TROOPS_PER_CITY } from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { DonateTroopsExecution } from "@sovnation/engine/execution/DonateTroopExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { TribeAttackBehavior } from "@sovnation/engine/execution/TribeAttackBehavior";
import { Game, Player } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { executeTicks } from "./util/utils";

/** What a nation sends at a person, of what it would at another nation
 *  (TROOPS_AT_PERSON in NationAttackBehavior). */
const AT_PERSON: Partial<Record<Difficulty, number>> = {
  [Difficulty.Hard]: 0.8,
  [Difficulty.Impossible]: 0.5,
};

describe("Ai Attack Behavior", () => {
  let game: Game;
  let bot: Player;
  let human: Player;
  let attackBehavior: TribeAttackBehavior;

  // Helper function for basic test setup
  async function setupTestEnvironment() {
    const testGame = await setup("big_plains", {
      infiniteGold: true,
      instantBuild: true,
      infiniteTroops: true,
    });

    // Add players
    const botInfo = new PlayerInfo(
      "bot_test",
      PlayerType.Bot,
      null,
      "bot_test",
    );
    const humanInfo = new PlayerInfo(
      "human_test",
      PlayerType.Human,
      null,
      "human_test",
    );
    testGame.addPlayer(botInfo);
    testGame.addPlayer(humanInfo);

    const testBot = testGame.player("bot_test");
    const testHuman = testGame.player("human_test");

    // Assign territories
    let landTileCount = 0;
    testGame.map().forEachTile((tile) => {
      if (!testGame.map().isLand(tile)) return;
      (landTileCount % 2 === 0 ? testBot : testHuman).conquer(tile);
      landTileCount++;
    });

    // Add troops
    testBot.addTroops(5000);
    testHuman.addTroops(5000);

    const behavior = new TribeAttackBehavior(
      new PseudoRandom(42),
      testGame,
      testBot,
      0.5,
      0.5,
      0.2,
    );

    return { testGame, testBot, testHuman, behavior };
  }

  // Helper functions for tile assignment
  function assignAlternatingLandTiles(
    game: Game,
    players: Player[],
    totalTiles: number,
  ) {
    let assigned = 0;
    game.map().forEachTile((tile) => {
      if (assigned >= totalTiles) return;
      if (!game.map().isLand(tile)) return;
      const player = players[assigned % players.length];
      player.conquer(tile);
      assigned++;
    });
  }

  beforeEach(async () => {
    const env = await setupTestEnvironment();
    game = env.testGame;
    bot = env.testBot;
    human = env.testHuman;
    attackBehavior = env.behavior;
  });

  test("bot cannot attack allied player", () => {
    // Form alliance (bot creates request to human)
    const allianceRequest = bot.createAllianceRequest(human);
    allianceRequest?.accept();

    expect(bot.isAlliedWith(human)).toBe(true);

    // Count attacks before attempting attack
    const attacksBefore = bot.outgoingAttacks().length;

    // Attempt attack (should be blocked)
    attackBehavior.sendAttack(human);

    // Execute a few ticks to process the attacks
    for (let i = 0; i < 5; i++) {
      game.executeNextTick();
    }

    expect(bot.isAlliedWith(human)).toBe(true);
    expect(human.incomingAttacks()).toHaveLength(0);
    // Should be same number of attacks (no new attack created)
    expect(bot.outgoingAttacks()).toHaveLength(attacksBefore);
  });

  test("nation cannot attack allied player", () => {
    // Create nation
    const nationInfo = new PlayerInfo(
      "nation_test",
      PlayerType.Nation,
      null,
      "nation_test",
    );
    game.addPlayer(nationInfo);
    const nation = game.player("nation_test");

    // Use helper for tile assignment
    assignAlternatingLandTiles(game, [bot, human, nation], 21); // 21 to ensure each gets 7 tiles

    nation.addTroops(1000);

    // Provide an emoji behavior so sendAttack can run the full Nation code
    // path; the attack on an ally must be blocked by AttackExecution's
    // alliance check regardless of what the AI decides.
    const nationRandom = new PseudoRandom(42);
    const nationEmoji = new NationEmojiBehavior(nationRandom, game, nation);
    const nationBehavior = new NationAttackBehavior(
      nationRandom,
      game,
      nation,
      0.5,
      0.5,
      0.2,
      new NationStance(nationRandom, game, nation),
      nationEmoji,
      new NationWarshipBehavior(nationRandom, game, nation, nationEmoji),
    );

    // Alliance between nation and human
    const allianceRequest = nation.createAllianceRequest(human);
    allianceRequest?.accept();

    expect(nation.isAlliedWith(human)).toBe(true);

    const attacksBefore = nation.outgoingAttacks().length;
    nation.addTroops(50_000);

    // Force the attack past shouldAttack's dice gate so the alliance check
    // in AttackExecution is the layer under test, regardless of RNG outcome.
    nationBehavior.sendAttack(human, true);

    // Execute a few ticks to process the attacks
    for (let i = 0; i < 5; i++) {
      game.executeNextTick();
    }

    expect(nation.isAlliedWith(human)).toBe(true);
    expect(nation.outgoingAttacks()).toHaveLength(attacksBefore);
  });
});

describe("Troops kept home for the other borders (rapport de force)", () => {
  /**
   * Sets up a game where a nation attacker borders a neighbor and a bot target.
   * All players get alternating land tiles so they share borders.
   */
  async function setupTroopFloorTest(difficulty: Difficulty) {
    const testGame = await setup("big_plains", {
      difficulty,
    });

    const attackerInfo = new PlayerInfo(
      "attacker",
      PlayerType.Nation,
      null,
      "attacker_id",
    );
    const neighborInfo = new PlayerInfo(
      "neighbor",
      PlayerType.Human,
      null,
      "neighbor_id",
    );
    const botInfo = new PlayerInfo(
      "target_bot",
      PlayerType.Bot,
      null,
      "bot_id",
    );
    testGame.addPlayer(attackerInfo);
    testGame.addPlayer(neighborInfo);
    testGame.addPlayer(botInfo);

    const attacker = testGame.player("attacker_id");
    const neighbor = testGame.player("neighbor_id");
    const bot = testGame.player("bot_id");

    // Assign alternating tiles so all three share borders
    let assigned = 0;
    testGame.map().forEachTile((tile) => {
      if (assigned >= 90) return;
      if (!testGame.map().isLand(tile)) return;
      const players = [attacker, neighbor, bot];
      players[assigned % 3].conquer(tile);
      assigned++;
    });

    // Give bot target a tiny amount of troops so it's a valid target
    bot.addTroops(100);

    // Nation type requires alliance and emoji behaviors
    const mockEmoji = {
      maybeSendAttackEmoji: vi.fn(),
      sendEmoji: vi.fn(),
    } as any;

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
      0.5, // triggerRatio
      0.3, // reserveRatio
      0.2, // expandRatio
      new NationStance(new PseudoRandom(42), testGame, attacker),
      mockEmoji,
      {} as any,
    );

    // Share of a border threat this nation keeps home: its temperament's
    // caution times the difficulty's
    const stance = behavior["stance"];
    const caution = stance.traits().caution * stance.dials().caution;
    return { testGame, attacker, neighbor, bot, behavior, caution };
  }

  it("Hard: keeps home what the neighbor holds on the border, times its caution", async () => {
    const { testGame, attacker, neighbor, bot, behavior, caution } =
      await setupTroopFloorTest(Difficulty.Hard);

    attacker.addTroops(100_000);
    neighbor.addTroops(90_000);

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(bot);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    // The stripes run along each other: the neighbor's whole army faces us
    const minRetained = Math.ceil(neighbor.troops() * caution);
    expect(exec.startTroops).toBeLessThanOrEqual(
      attacker.troops() - minRetained,
    );
  });

  it("Hard: a second attack sent in the same tick keeps the reserve home", async () => {
    const { testGame, attacker, neighbor, behavior } =
      await setupTroopFloorTest(Difficulty.Hard);
    const maxTroops = testGame.config().maxTroops(attacker);
    attacker.addTroops(maxTroops);
    neighbor.addTroops(1_000);

    // Like a landing follow-up and the regular attack decision on one tick:
    // the second only finds what the first left of the same allowance.
    expect(behavior.strike(neighbor)).toBe(true);
    behavior.sendAttack(neighbor, true);
    testGame.executeNextTick();

    expect(attacker.outgoingAttacks()).toHaveLength(1);
    expect(attacker.troops()).toBeGreaterThanOrEqual(maxTroops * 0.3);
  });

  it("Hard: keeps the reserve when troops above max are cut back before the attack starts", async () => {
    const { testGame, attacker, neighbor, behavior } =
      await setupTroopFloorTest(Difficulty.Hard);
    testGame.addExecution(new PlayerExecution(attacker));
    testGame.executeNextTick();
    const maxTroops = testGame.config().maxTroops(attacker);
    attacker.setTroops(maxTroops * 2);
    neighbor.addTroops(1_000);

    expect(behavior.sendAttack(neighbor, true)).toBe(true);
    testGame.executeNextTick();

    expect(attacker.outgoingAttacks()).toHaveLength(1);
    expect(attacker.troops()).toBeGreaterThanOrEqual(maxTroops * 0.3);
  });

  it("Hard: prevents attack when nation troops are below the neighbor's border threat times its caution", async () => {
    const { testGame, attacker, neighbor, bot, behavior } =
      await setupTroopFloorTest(Difficulty.Hard);

    // Caution is at least 0.68 on Hard: keeps 3_400 or more home of 3_000
    attacker.addTroops(3_000);
    neighbor.addTroops(5_000);

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(bot);

    expect(result).toBe(false);
    expect(addExecSpy).not.toHaveBeenCalled();
  });

  it("Hard: skips attack when capped troops are < 20% of target's troops", async () => {
    const { testGame, attacker, neighbor, behavior } =
      await setupTroopFloorTest(Difficulty.Hard);

    // Add a strong nation target sharing borders
    const targetInfo = new PlayerInfo(
      "strong_target",
      PlayerType.Nation,
      null,
      "target_id",
    );
    testGame.addPlayer(targetInfo);
    const target = testGame.player("target_id");

    // Give target some tiles from the attacker's pool
    let stolen = 0;
    for (const tile of Array.from(attacker.tiles())) {
      if (stolen >= 20) break;
      target.conquer(tile);
      stolen++;
    }

    attacker.addTroops(100_000);
    neighbor.addTroops(100_000);
    target.addTroops(300_000);
    // troopSendCap keeps home at least 0.68 x 300_000 (the target counts as a
    // threat too): nothing left, so the attack is blocked

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(target);

    expect(result).toBe(false);
    expect(addExecSpy).not.toHaveBeenCalled();
  });

  it("Impossible: keeps home what the neighbor holds on the border, times its caution", async () => {
    const { testGame, attacker, neighbor, behavior, caution } =
      await setupTroopFloorTest(Difficulty.Impossible);

    attacker.addTroops(100_000);
    neighbor.addTroops(60_000);

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    // Attack the neighbor directly (forced: a person is spared the first minutes)
    const result = behavior.sendAttack(neighbor, true);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    const minRetained = Math.ceil(neighbor.troops() * caution);
    const expectedCap = Math.max(0, attacker.troops() - minRetained);
    expect(exec.startTroops).toBeLessThanOrEqual(
      expectedCap * AT_PERSON[Difficulty.Impossible]!,
    );
  });

  it("Easy: keeps less home than Hard would", async () => {
    const { testGame, attacker, neighbor, bot, behavior } =
      await setupTroopFloorTest(Difficulty.Easy);

    attacker.addTroops(100_000);
    neighbor.addTroops(20_000);
    // Easy's caution is at most 0.55 x 1.2 = 0.66, Hard's at least 0.8 x 0.85 = 0.68

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(bot);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    const home = Math.min(
      attacker.troops(),
      testGame.config().maxTroops(attacker),
    );
    const hardCap = home - Math.ceil(neighbor.troops() * 0.68);
    expect(exec.startTroops).toBeGreaterThan(hardCap);
  });

  it("Easy: stays home next to a neighbor much stronger on the border", async () => {
    const { testGame, attacker, neighbor, bot, behavior } =
      await setupTroopFloorTest(Difficulty.Easy);

    attacker.addTroops(100_000);
    neighbor.addTroops(200_000);

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    expect(behavior.sendAttack(bot)).toBe(false);
    expect(addExecSpy).not.toHaveBeenCalled();
  });

  it("Hard: a strong bot neighbor doesn't hold back troops for free land", async () => {
    const testGame = await setup("big_plains", { difficulty: Difficulty.Hard });
    const nation = testGame.addPlayer(
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    );
    const bot = testGame.addPlayer(
      new PlayerInfo("bot", PlayerType.Bot, null, "bot_id"),
    );
    let assigned = 0;
    testGame.map().forEachTile((tile) => {
      if (assigned >= 90 || !testGame.map().isLand(tile)) return;
      [nation, bot][assigned++ % 2].conquer(tile);
    });
    nation.setTroops(100_000);
    bot.addTroops(1_000_000);
    expect(nation.nearby()).toContain(bot);

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      nation,
      0.5, // triggerRatio
      0.3, // reserveRatio
      0.2, // expandRatio
      new NationStance(new PseudoRandom(42), testGame, nation),
      { maybeSendAttackEmoji: vi.fn(), sendEmoji: vi.fn() } as any,
      {} as any,
    );

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    expect(behavior.sendAttack(testGame.terraNullius())).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0] instanceof AttackExecution,
    )?.[0] as any;
    // Counting the bot as a threat would leave only a 5% trickle
    expect(exec.startTroops).toBeCloseTo(
      nation.troops() - 0.2 * testGame.config().maxTroops(nation),
    );
  });

  it("Team: troopSendCap returns Infinity — no cap in team games", async () => {
    // Same setup as Hard cap test but with GameMode.Team
    const testGame = await setup("big_plains", {
      difficulty: Difficulty.Hard,
      gameMode: GameMode.Team,
      playerTeams: 2,
    });

    const attackerInfo = new PlayerInfo(
      "attacker",
      PlayerType.Nation,
      null,
      "attacker_id",
    );
    const neighborInfo = new PlayerInfo(
      "neighbor",
      PlayerType.Human,
      null,
      "neighbor_id",
    );
    const botInfo = new PlayerInfo(
      "target_bot",
      PlayerType.Bot,
      null,
      "bot_id",
    );
    testGame.addPlayer(attackerInfo);
    testGame.addPlayer(neighborInfo);
    testGame.addPlayer(botInfo);

    const attacker = testGame.player("attacker_id");
    const neighbor = testGame.player("neighbor_id");
    const bot = testGame.player("bot_id");

    let assigned = 0;
    testGame.map().forEachTile((tile) => {
      if (assigned >= 90) return;
      if (!testGame.map().isLand(tile)) return;
      const players = [attacker, neighbor, bot];
      players[assigned % 3].conquer(tile);
      assigned++;
    });
    // Strong enough that taking it needs more than the FFA cap below
    bot.addTroops(20_000);

    const mockEmoji = {
      maybeSendAttackEmoji: vi.fn(),
      sendEmoji: vi.fn(),
    } as any;

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
      0.5,
      0.3,
      0.2,
      new NationStance(new PseudoRandom(42), testGame, attacker),
      mockEmoji,
      {} as any,
    );

    // In FFA Hard, attacker with 100k and neighbor with 90k would cap
    // attack troops to 32.5k. In Team mode, troopSendCap returns Infinity
    // so the attack is not capped by neighbor strength.
    attacker.addTroops(100_000);
    neighbor.addTroops(90_000);

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(bot);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    // In FFA Hard, troops would be capped to 32.5k. In Team mode, no cap.
    expect(exec.startTroops).toBeGreaterThan(32_500);
  });

  it("Team: isAttackTooWeak returns false — weak attacks allowed in team games", async () => {
    // Same setup as the FFA "skips attack when capped troops are < 20%" test
    // but with GameMode.Team. In FFA Hard, the attack would be blocked.
    const testGame = await setup("big_plains", {
      difficulty: Difficulty.Hard,
      gameMode: GameMode.Team,
      playerTeams: 2,
    });

    const attackerInfo = new PlayerInfo(
      "attacker",
      PlayerType.Nation,
      null,
      "attacker_id",
    );
    const neighborInfo = new PlayerInfo(
      "neighbor",
      PlayerType.Human,
      null,
      "neighbor_id",
    );
    testGame.addPlayer(attackerInfo);
    testGame.addPlayer(neighborInfo);

    const attacker = testGame.player("attacker_id");
    const neighbor = testGame.player("neighbor_id");

    // Add a strong nation target sharing borders
    const targetInfo = new PlayerInfo(
      "strong_target",
      PlayerType.Nation,
      null,
      "target_id",
    );
    testGame.addPlayer(targetInfo);
    const target = testGame.player("target_id");

    let assigned = 0;
    testGame.map().forEachTile((tile) => {
      if (assigned >= 90) return;
      if (!testGame.map().isLand(tile)) return;
      const players = [attacker, neighbor, target];
      players[assigned % 3].conquer(tile);
      assigned++;
    });

    const mockEmoji = {
      maybeSendAttackEmoji: vi.fn(),
      sendEmoji: vi.fn(),
    } as any;

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
      0.5,
      0.3,
      0.2,
      new NationStance(new PseudoRandom(42), testGame, attacker),
      mockEmoji,
      {} as any,
    );

    attacker.addTroops(100_000);
    neighbor.addTroops(100_000);
    target.addTroops(300_000);
    // In FFA Hard: troopSendCap = 25k, 20% of target = 60k → blocked.
    // In Team mode: isAttackTooWeak returns false, so the attack proceeds
    // even though troops would be below 20% of the target.

    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(target);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    expect(exec.startTroops).toBeGreaterThan(0);
  });

  it("Hard: nation under attack bypasses troopSendCap and isAttackTooWeak", async () => {
    const { testGame, attacker, neighbor, behavior } =
      await setupTroopFloorTest(Difficulty.Hard);

    // Neighbor has far more troops, so the normal cap would be 0
    attacker.addTroops(100_000);
    neighbor.addTroops(200_000);
    // Keeping at least 0.68 x 200k home leaves nothing: without the bypass,
    // the nation couldn't attack at all.

    // Simulate the neighbor attacking with 50k troops
    testGame.addExecution(new AttackExecution(50_000, neighbor, attacker.id()));
    testGame.executeNextTick();
    expect(attacker.incomingAttacks().length).toBeGreaterThan(0);

    // With incoming attacks, troopSendCap raises to at least totalIncoming
    const addExecSpy = vi.spyOn(testGame, "addExecution");
    const result = behavior.sendAttack(neighbor);

    expect(result).toBe(true);
    const exec = addExecSpy.mock.calls.find(
      (c) => c[0].constructor.name === "AttackExecution",
    )?.[0] as any;
    expect(exec).toBeDefined();
    // The bypass allows retaliation with the incoming 50k, less the fifth a
    // person is spared on this level
    expect(exec.startTroops).toBeGreaterThanOrEqual(
      50_000 * AT_PERSON[Difficulty.Hard]!,
    );
  });
});

describe("Juicy target strategy", () => {
  /**
   * Sets up an attacker bordering a tiny/weak enemy and a large,
   * structure-rich enemy that's under-defended relative to its own troop cap.
   */
  async function setupJuicyTest() {
    const testGame = await setup("big_plains", { infiniteGold: true });

    const attackerInfo = new PlayerInfo(
      "attacker",
      PlayerType.Nation,
      null,
      "attacker_id",
    );
    const weakInfo = new PlayerInfo("weak", PlayerType.Human, null, "weak_id");
    const richInfo = new PlayerInfo("rich", PlayerType.Human, null, "rich_id");
    testGame.addPlayer(attackerInfo);
    testGame.addPlayer(weakInfo);
    testGame.addPlayer(richInfo);

    const attacker = testGame.player("attacker_id");
    const weak = testGame.player("weak_id");
    const rich = testGame.player("rich_id");

    // Base share so all three border each other
    let assigned = 0;
    const base = [attacker, weak, rich];
    testGame.map().forEachTile((tile) => {
      if (assigned >= 90) return;
      if (!testGame.map().isLand(tile)) return;
      base[assigned % 3].conquer(tile);
      assigned++;
    });

    // Give `rich` a lot more territory than `weak` — the actual prize
    let extra = 0;
    testGame.map().forEachTile((tile) => {
      if (extra >= 300) return;
      if (!testGame.map().isLand(tile) || testGame.hasOwner(tile)) return;
      rich.conquer(tile);
      extra++;
    });

    // `rich` gets a few upgraded cities (level 3 each); `weak` gets none
    for (const tile of Array.from(rich.tiles()).slice(0, 3)) {
      const city = rich.buildUnit(UnitType.City, tile, {});
      city.increaseLevel();
      city.increaseLevel();
    }

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
      0.5,
      0.3,
      0.2,
      new NationStance(new PseudoRandom(42), testGame, attacker),
      {} as any,
      {} as any,
    );

    return { testGame, attacker, weak, rich, behavior };
  }

  it("prefers the large, structure-rich, under-defended enemy over a tiny weak one", async () => {
    const { testGame, attacker, weak, rich, behavior } = await setupJuicyTest();

    attacker.setTroops(5_000_000);
    // Both must clear the 25%-fewer-troops safety threshold, but `rich` is
    // far below its own troop cap — that's what makes it juicier than `weak`.
    weak.setTroops(50_000);
    rich.setTroops(Math.floor(testGame.config().maxTroops(rich) * 0.1));

    const target = (behavior as any).findJuicyTarget([weak, rich]);
    expect(target).toBe(rich);
  });

  it("excludes enemies with less than a 25% troop deficit, regardless of size", async () => {
    const { attacker, rich, behavior } = await setupJuicyTest();

    attacker.setTroops(100_000);
    // Only 20% fewer troops than the attacker — fails the 25% safety margin
    // even though `rich` is otherwise the juiciest candidate on the map.
    rich.setTroops(80_000);

    const target = (behavior as any).findJuicyTarget([rich]);
    expect(target).toBeNull();
  });
});

describe("Rapport de force target choice - end-to-end via maybeAttack", () => {
  /**
   * Partitions the entire map into three vertical stripes (weak | attacker |
   * rich), so there's no unowned or nuked land anywhere. That matters because
   * `maybeAttack()` has an early TerraNullius out, and `nuked` sits ahead of
   * `juicy` in both priority lists — either would pre-empt `juicy` if the
   * attacker bordered any unowned land.
   */
  async function setupEndToEnd(difficulty: Difficulty) {
    const testGame = await setup("big_plains", { difficulty }, [
      new PlayerInfo("attacker", PlayerType.Nation, null, "attacker_id"),
      new PlayerInfo("weak", PlayerType.Nation, null, "weak_id"),
      new PlayerInfo("rich", PlayerType.Nation, null, "rich_id"),
    ]);

    const attacker = testGame.player("attacker_id");
    const weak = testGame.player("weak_id");
    const rich = testGame.player("rich_id");

    const width = testGame.map().width();
    const height = testGame.map().height();
    const attackerX0 = 40;
    const attackerX1 = 60;
    expect(width).toBeGreaterThan(attackerX1);

    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        const tile = testGame.ref(x, y);
        if (!testGame.map().isLand(tile)) continue;
        if (x < attackerX0) weak.conquer(tile);
        else if (x < attackerX1) attacker.conquer(tile);
        else rich.conquer(tile);
      }
    }

    expect(attacker.sharesBorderWith(weak)).toBe(true);
    expect(attacker.sharesBorderWith(rich)).toBe(true);

    // Cities lift the attacker's max troops above the 5M it gets
    for (const tile of Array.from(attacker.tiles()).slice(0, 4)) {
      const city = attacker.buildUnit(UnitType.City, tile, {});
      for (let i = 0; i < 7; i++) city.increaseLevel();
    }
    attacker.setTroops(5_000_000);
    expect(testGame.config().maxTroops(attacker)).toBeGreaterThan(5_000_000);
    // Both must clear the 15%-of-own-max floor (else `veryWeak` would grab
    // them first) and the 75%-of-attacker cap (else `juicy` would reject
    // them). `rich` is still the juicier one: more tiles, upgraded cities,
    // and further below its own troop cap - but also has MORE troops than
    // `weak`, so `weakest` would never pick it.
    weak.setTroops(Math.floor(testGame.config().maxTroops(weak) * 0.5));
    for (const tile of Array.from(rich.tiles()).slice(0, 3)) {
      const city = rich.buildUnit(UnitType.City, tile, {});
      city.increaseLevel();
      city.increaseLevel();
    }
    rich.setTroops(Math.floor(testGame.config().maxTroops(rich) * 0.3));

    const emojiBehavior = new NationEmojiBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
    );
    const allianceBehavior = new NationStance(
      new PseudoRandom(42),
      testGame,
      attacker,
    );
    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      attacker,
      0.0, // triggerRatio — always ready so strategy selection is deterministic
      0.0, // reserveRatio
      0.2, // expandRatio
      allianceBehavior,
      emojiBehavior,
      new NationWarshipBehavior(
        new PseudoRandom(42),
        testGame,
        attacker,
        emojiBehavior,
      ),
    );

    return { testGame, attacker, weak, rich, behavior };
  }

  it.each([Difficulty.Hard, Difficulty.Impossible])(
    "%s: attacks the neighbor a war takes the most land from, not the one with the fewest troops",
    async (difficulty) => {
      const { testGame, attacker, weak, rich, behavior } =
        await setupEndToEnd(difficulty);

      // `weak` has fewer troops, but `rich` spreads more troops over far more
      // land, thinner: the same army takes more of it.
      expect(weak.troops()).toBeLessThan(rich.troops());

      const before = attacker.outgoingAttacks().length;
      behavior.maybeAttack();
      executeTicks(testGame, 1);

      const attacks = attacker.outgoingAttacks().slice(before);
      expect(attacks.length).toBeGreaterThan(0);
      for (const attack of attacks) {
        expect(attack.target()).toBe(rich);
      }
    },
  );
});

describe("Retaliation by difficulty - end-to-end via maybeAttack", () => {
  /**
   * Three full-height stripes (enemy | nation | other): the nation borders two
   * non-allied humans and no unowned land, so nothing pre-empts the attack
   * logic. `enemy` is the one attacking the nation.
   */
  async function setupRetaliation(difficulty: Difficulty) {
    const testGame = await setup("big_plains", { difficulty }, [
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("enemy", PlayerType.Human, null, "enemy_id"),
      new PlayerInfo("other", PlayerType.Human, null, "other_id"),
    ]);

    const nation = testGame.player("nation_id");
    const enemy = testGame.player("enemy_id");
    const other = testGame.player("other_id");

    for (let x = 0; x < testGame.map().width(); x++) {
      for (let y = 0; y < testGame.map().height(); y++) {
        const tile = testGame.ref(x, y);
        if (!testGame.map().isLand(tile)) continue;
        if (x < 40) enemy.conquer(tile);
        else if (x < 60) nation.conquer(tile);
        else other.conquer(tile);
      }
    }

    const emojiBehavior = new NationEmojiBehavior(
      new PseudoRandom(42),
      testGame,
      nation,
    );
    const allianceBehavior = new NationStance(
      new PseudoRandom(42),
      testGame,
      nation,
    );
    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      testGame,
      nation,
      0.5, // triggerRatio
      0.3, // reserveRatio
      0.2, // expandRatio
      allianceBehavior,
      emojiBehavior,
      new NationWarshipBehavior(
        new PseudoRandom(42),
        testGame,
        nation,
        emojiBehavior,
      ),
    );

    return { testGame, nation, enemy, other, behavior };
  }

  function attack(
    testGame: Game,
    attacker: Player,
    target: Player,
    troops: number,
  ) {
    testGame.addExecution(new AttackExecution(troops, attacker, target.id()));
    testGame.executeNextTick();
  }

  function sentAttacks(spy: { mock: { calls: any[][] } }, target: Player) {
    return spy.mock.calls
      .map((c) => c[0])
      .filter(
        (e): e is AttackExecution =>
          e instanceof AttackExecution && e.targetID() === target.id(),
      );
  }

  it.each([
    [Difficulty.Impossible, 1],
    [Difficulty.Hard, 1],
    [Difficulty.Medium, 0],
    [Difficulty.Easy, 0],
  ])(
    "%s: attacked while below its reserve ratio, sends %i counterattack",
    async (difficulty, expected) => {
      const { testGame, nation, enemy, behavior } =
        await setupRetaliation(difficulty);

      // Below the 0.3 reserve, above the 0.2 expand floor
      nation.setTroops(Math.floor(testGame.config().maxTroops(nation) * 0.25));
      enemy.setTroops(100_000);
      attack(testGame, enemy, nation, 30_000);
      expect(nation.incomingAttacks().length).toBeGreaterThan(0);

      const spy = vi.spyOn(testGame, "addExecution");
      behavior.maybeAttack();

      expect(sentAttacks(spy, enemy)).toHaveLength(expected);
    },
  );

  it.each([Difficulty.Medium, Difficulty.Hard, Difficulty.Impossible])(
    "%s: attacked while above its reserve but below its trigger ratio, counterattacks",
    async (difficulty) => {
      const { testGame, nation, enemy, behavior } =
        await setupRetaliation(difficulty);

      nation.setTroops(Math.floor(testGame.config().maxTroops(nation) * 0.4));
      enemy.setTroops(100_000);
      attack(testGame, enemy, nation, 30_000);

      const spy = vi.spyOn(testGame, "addExecution");
      behavior.maybeAttack();

      expect(sentAttacks(spy, enemy)).toHaveLength(1);
    },
  );

  it.each([
    [Difficulty.Hard, 0.75],
    [Difficulty.Impossible, 0.9],
  ])(
    "%s FFA: cancels the attack and matches the attacker's home army when other neighbors allow it",
    async (difficulty, retain) => {
      const { testGame, nation, enemy, other, behavior } =
        await setupRetaliation(difficulty);

      nation.setTroops(560_000);
      other.setTroops(20_000);
      enemy.setTroops(330_000);
      attack(testGame, enemy, nation, 50_000);

      const incoming = nation
        .incomingAttacks()
        .reduce((sum, a) => sum + a.troops(), 0);
      // Keeping the usual share of the attacker's own home army would allow far less
      const capCountingAttacker = Math.max(
        nation.troops() - Math.ceil(enemy.troops() * retain),
        incoming,
      );
      const counter = incoming + enemy.troops();
      const capFromOther = nation.troops() - Math.ceil(other.troops() * retain);

      const spy = vi.spyOn(testGame, "addExecution");
      behavior.maybeAttack();

      const [exec] = sentAttacks(spy, enemy);
      expect(exec).toBeDefined();
      // What it would send at another nation
      const sent =
        ((exec as any).startTroops as number) / AT_PERSON[difficulty]!;
      expect(sent).toBeGreaterThan(capCountingAttacker);
      expect(sent).toBeGreaterThanOrEqual(counter);
      expect(sent).toBeLessThanOrEqual(capFromOther);
    },
  );

  it("Impossible FFA: keeps its reserve when it can't afford to counter an attack", async () => {
    const { testGame, nation, enemy, other, behavior } = await setupRetaliation(
      Difficulty.Impossible,
    );

    nation.setTroops(300_000);
    other.setTroops(400_000);
    enemy.setTroops(500_000);
    attack(testGame, enemy, nation, 350_000);

    const reserve = testGame.config().maxTroops(nation) * 0.3;

    const spy = vi.spyOn(testGame, "addExecution");
    behavior.maybeAttack();

    const [exec] = sentAttacks(spy, enemy);
    expect(exec).toBeDefined();
    const sent = (exec as any).startTroops as number;
    expect(sent).toBeGreaterThan(0);
    expect(nation.troops() - sent).toBeGreaterThanOrEqual(reserve - 1);
  });

  it("Impossible FFA: only cancels the incoming troops when another neighbor is too strong", async () => {
    const { testGame, nation, enemy, other, behavior } = await setupRetaliation(
      Difficulty.Impossible,
    );

    nation.setTroops(300_000);
    other.setTroops(900_000);
    enemy.setTroops(100_000);
    attack(testGame, enemy, nation, 40_000);

    const incoming = nation
      .incomingAttacks()
      .reduce((sum, a) => sum + a.troops(), 0);

    const spy = vi.spyOn(testGame, "addExecution");
    behavior.maybeAttack();

    const [exec] = sentAttacks(spy, enemy);
    expect(exec).toBeDefined();
    expect((exec as any).startTroops).toBeCloseTo(
      incoming * AT_PERSON[Difficulty.Impossible]!,
    );
  });

  it.each([
    [
      Difficulty.Impossible,
      "a wave bigger than its whole army",
      150_000,
      450_000,
      300_000,
    ],
    [
      Difficulty.Impossible,
      "a wave it can just cancel and push back",
      300_000,
      280_000,
      80_000,
    ],
    [
      Difficulty.Hard,
      "a wave bigger than its whole army",
      150_000,
      450_000,
      300_000,
    ],
    [
      Difficulty.Hard,
      "a wave it can just cancel and push back",
      300_000,
      280_000,
      80_000,
    ],
  ])(
    "%s FFA: never empties its home army answering %s",
    async (difficulty, _scenario, nationTroops, enemyTroops, wave) => {
      const { testGame, nation, enemy, other, behavior } =
        await setupRetaliation(difficulty);

      // No other threat, so only the home floor holds troops back
      other.setTroops(0);
      nation.setTroops(nationTroops);
      enemy.setTroops(enemyTroops);
      attack(testGame, enemy, nation, wave);

      const floor = testGame.config().maxTroops(nation) * 0.2;

      const spy = vi.spyOn(testGame, "addExecution");
      behavior.maybeAttack();

      const [exec] = sentAttacks(spy, enemy);
      expect(exec).toBeDefined();
      const sent = (exec as any).startTroops as number;
      expect(sent).toBeGreaterThan(0);
      expect(nation.troops() - sent).toBeGreaterThanOrEqual(floor - 1);
    },
  );

  it.each([
    [Difficulty.Impossible, false],
    [Difficulty.Hard, false],
    [Difficulty.Easy, true],
  ])(
    "%s: may send random boats while under attack: %s",
    async (difficulty, expected) => {
      const { testGame, nation, enemy, behavior } =
        await setupRetaliation(difficulty);

      nation.setTroops(200_000);
      enemy.setTroops(100_000);
      attack(testGame, enemy, nation, 30_000);

      const boatSpy = vi.spyOn(behavior as any, "attackWithRandomBoat");
      for (let i = 0; i < 60; i++) behavior.maybeAttack();

      expect(boatSpy.mock.calls.length > 0).toBe(expected);
    },
  );
});

describe("City troops and expansion", () => {
  // A Hard nation with 30 city levels but few troops, bordering free land, a bot and a human
  async function setupCityRich(startingGold: number) {
    const game = await setup("big_plains", {
      difficulty: Difficulty.Hard,
      startingGold,
    });
    const add = (id: string, type: PlayerType) =>
      game.addPlayer(new PlayerInfo(id, type, null, `${id}_id`));
    const nation = add("nation", PlayerType.Nation);
    const bot = add("bot", PlayerType.Bot);
    const human = add("human", PlayerType.Human);
    let assigned = 0;
    game.map().forEachTile((tile) => {
      if (assigned >= 90 || !game.map().isLand(tile)) return;
      [nation, bot, human][assigned++ % 3].conquer(tile);
    });
    const city = nation.buildUnit(
      UnitType.City,
      Array.from(nation.tiles())[0],
      {},
    );
    for (let level = 1; level < 30; level++) city.increaseLevel();
    nation.addTroops(100_000);
    bot.addTroops(100);
    // Too few to be a threat worth keeping troops home for
    human.setTroops(1_000);

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      game,
      nation,
      0.5, // triggerRatio
      0.3, // reserveRatio
      0.2, // expandRatio
      new NationStance(new PseudoRandom(42), game, nation),
      { maybeSendAttackEmoji: vi.fn(), sendEmoji: vi.fn() } as any,
      {} as any,
    );
    const attacks = vi.spyOn(game, "addExecution");
    const sent = () =>
      attacks.mock.calls
        .map((c) => c[0])
        .filter((e): e is AttackExecution => e instanceof AttackExecution);
    return { game, nation, bot, human, behavior, sent };
  }

  it("with high starting gold, keeps the expand ratio of its max troops without cities when taking free land", async () => {
    const { game, nation, behavior, sent } = await setupCityRich(25_000_000);
    const config = game.config();
    expect(
      config.maxTroops(nation) - config.maxTroopsWithoutCities(nation),
    ).toBe(30 * TROOPS_PER_CITY);
    // A few percent of the 4.6M max troops, and below the trigger ratio of the max without cities
    nation.setTroops(Math.floor(0.4 * config.maxTroopsWithoutCities(nation)));
    expect(behavior.sendAttack(game.terraNullius())).toBe(true);
    expect(sent()[0]["startTroops"]).toBeCloseTo(
      nation.troops() - 0.2 * config.maxTroopsWithoutCities(nation),
    );
  });

  it("with high starting gold, attacks bots, but not players, below the reserve ratio its cities raise", async () => {
    const { bot, human, behavior, sent } = await setupCityRich(25_000_000);
    behavior["attackBestTarget"]([bot, human]);
    expect(sent().map((e) => e.targetID())).toEqual([bot.id()]);
    expect(behavior.sendAttack(human)).toBe(false);
  });

  it("without high starting gold, waits for the ratios of its max troops with cities", async () => {
    const { game, bot, human, behavior, sent } = await setupCityRich(0);
    expect(behavior.sendAttack(game.terraNullius())).toBe(false);
    behavior["attackBestTarget"]([bot, human]);
    expect(sent()).toEqual([]);
  });
});

describe("Troop donations to teammates", () => {
  // Five stripes. "busy" and "strong" fight the enemy, "idle" has no troops but isn't fighting.
  async function setupTeam(gameConfig: Partial<GameConfig> = {}) {
    const ids = ["nation", "busy", "strong", "idle", "enemy"];
    const game = await setup(
      "big_plains",
      {
        gameMode: GameMode.Team,
        playerTeams: 2,
        donateTroops: true,
        difficulty: Difficulty.Impossible,
        ...gameConfig,
      },
      ids.map(
        (id, i) =>
          new PlayerInfo(
            id,
            i === 0 ? PlayerType.Nation : PlayerType.Human,
            null,
            id,
            false,
            null,
            [],
            id === "enemy" ? 1 : 0,
          ),
      ),
    );
    const [nation, busy, strong, idle, enemy] = ids.map((id) =>
      game.player(id),
    );
    const owners = [nation, busy, strong, idle, enemy];
    game.map().forEachTile((tile) => {
      if (!game.map().isLand(tile)) return;
      owners[Math.floor((game.x(tile) * owners.length) / game.width())].conquer(
        tile,
      );
    });
    nation.setTroops(500_000);
    busy.setTroops(1_000);
    strong.setTroops(200_000);
    idle.setTroops(0);
    enemy.setTroops(100_000);
    busy.createAttack(enemy, 1_000, null, new Set());
    strong.createAttack(enemy, 1_000, null, new Set());

    const behavior = new NationAttackBehavior(
      new PseudoRandom(42),
      game,
      nation,
      0.5, // triggerRatio
      0.3, // reserveRatio
      0.2, // expandRatio
      {} as any,
      {} as any,
      {} as any,
    );
    const spy = vi.spyOn(game, "addExecution");
    const donations = () =>
      spy.mock.calls
        .map((c) => c[0])
        .filter((e) => e instanceof DonateTroopsExecution);
    return { game, nation, busy, behavior, donations };
  }

  it("Impossible gives its troops above the reserve to the fighting teammate lowest on troops", async () => {
    const { game, nation, busy, behavior, donations } = await setupTeam();
    expect(behavior["donateTroops"]()).toBe(true);
    const [donation] = donations();
    expect(donation["recipientID"]).toBe(busy.id());
    expect(donation["troops"]).toBeCloseTo(
      nation.troops() - 0.3 * game.config().maxTroops(nation),
    );
  });

  it.each([
    ["in public games", { gameType: GameType.Public }],
    ["on Easy", { difficulty: Difficulty.Easy }],
    ["with troop donations off", { donateTroops: false }],
  ])("doesn't donate %s", async (_, gameConfig) => {
    const { behavior, donations } = await setupTeam(gameConfig);
    expect(behavior["donateTroops"]()).toBe(false);
    expect(donations()).toEqual([]);
  });
});
