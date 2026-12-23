import {
  CheatOrder,
  CheatOrderSchema,
  CheatRefusal,
} from "@sovnation/engine-api/Cheats";
import {
  Difficulty,
  GameType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  CheatUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { GameMapType } from "@sovnation/engine-api/game/Maps.gen";
import { AllPlayersStats, GameConfig } from "@sovnation/engine-api/Schemas";
import { CHEAT_FULL_TROOPS } from "@sovnation/engine-lib/configuration/Config";
import {
  WORLD_EVENT_FIRST_SECONDS,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { EngineConfig } from "@sovnation/engine/configuration/EngineConfig";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  CHEAT_FULL_GOLD,
  CheatDirectorExecution,
} from "@sovnation/engine/execution/cheat/CheatDirectorExecution";
import { nationExecution } from "@sovnation/engine/execution/cheat/CheatLand";
import { nationMind } from "@sovnation/engine/execution/cheat/CheatMind";
import { CheatOrderExecution } from "@sovnation/engine/execution/cheat/CheatOrderExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { empReadyAt } from "@sovnation/engine/execution/strike/EmpShot";
import { WinCheckExecution } from "@sovnation/engine/execution/WinCheckExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { playerInfo, setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";

/** SovNation: the solo test panel's orders on land, on a flat map. */

const GAME = "cheatgame";
let game: Game;
let me: Player;
let ann: Player;
let bob: Player;

/** Three countries side by side: the person, then two nations. */
async function world(
  config: Partial<GameConfig> = {},
  rules?: typeof EngineConfig,
): Promise<void> {
  const people = [
    playerInfo("me", PlayerType.Human),
    playerInfo("ann", PlayerType.Nation),
    playerInfo("bob", PlayerType.Nation),
  ];
  game = await setup("big_plains", config, people, undefined, rules);
  [me, ann, bob] = ["me", "ann", "bob"].map((id) => game.player(id));
  const width = 30;
  [me, ann, bob].forEach((p, i) => {
    for (let x = i * width; x < (i + 1) * width; x++) {
      for (let y = 0; y < 60; y++) p.conquer(game.ref(x, y));
    }
    p.setSpawnTile(game.ref(i * width + 15, 30));
    p.addTroops(50_000);
    game.addExecution(new PlayerExecution(p));
  });
  game.executeNextTick();
}

/** Gives one order and says what the panel is told. */
function order(o: CheatOrder, by: Player = me): CheatRefusal | null {
  game.addExecution(
    new CheatOrderExecution(by, CheatOrderSchema.parse(o), GAME),
  );
  game.executeNextTick();
  const updates = game.executeNextTick()[GameUpdateType.Cheat] as CheatUpdate[];
  expect(updates).toHaveLength(1);
  expect(updates[0].order).toBe(o.do);
  return updates[0].refusal;
}

function run(ticks: number): void {
  for (let i = 0; i < ticks; i++) game.executeNextTick();
}

const at = (x: number, y: number) => game.ref(x, y);

describe("the test panel's orders", () => {
  beforeEach(() => world());

  test("only a solo game's person is obeyed", async () => {
    const quiet = (o: CheatOrder, by: Player) => {
      game.addExecution(new CheatOrderExecution(by, o, GAME));
      const seen = [game.executeNextTick(), game.executeNextTick()];
      return seen.flatMap((u) => u[GameUpdateType.Cheat]);
    };
    expect(quiet({ do: "gold", player: "ann", amount: 5e6 }, ann)).toHaveLength(
      0,
    );
    await world({ gameType: GameType.Private });
    const gold = me.gold();
    expect(quiet({ do: "gold", player: "me", amount: 5e6 }, me)).toHaveLength(
      0,
    );
    expect(me.gold() - gold).toBeLessThan(1_000_000n);
    game.config().setCheats({ gold: "all", frozen: "all" });
    expect(game.config().cheats()).toBeUndefined();
  });

  test("gold and troops, added or exact, for anyone, above the cap", () => {
    expect(order({ do: "gold", player: "ann", amount: 3e6, exact: true })).toBe(
      null,
    );
    expect(Number(ann.gold())).toBeGreaterThanOrEqual(3e6);
    expect(Number(ann.gold())).toBeLessThan(3.1e6);
    const cap = game.config().maxTroops(ann);
    order({ do: "troops", player: "ann", amount: cap * 4, exact: true });
    run(30);
    expect(ann.troops()).toBeGreaterThanOrEqual(cap * 4 * 0.99);
    expect(game.config().maxTroops(ann)).toBe(cap * 4);
    expect(order({ do: "gold", player: "nobody", amount: 1 })).toBe(
      "no_player",
    );
  });

  test("a huge army given to a small country stays, conquests on top", () => {
    order({ do: "troops", player: "ann", amount: 5e6, exact: true });
    expect(game.config().maxTroops(ann)).toBeGreaterThanOrEqual(5e6);
    ann.addTroops(2_000);
    run(20);
    expect(ann.troops()).toBeGreaterThan(4.9e6);
  });

  test("endless gold and troops fill up again, for whom they are on", () => {
    order({ do: "rules", rules: { gold: "me", troops: "nations" } });
    run(2);
    expect(me.gold()).toBeGreaterThanOrEqual(CHEAT_FULL_GOLD);
    expect(ann.gold()).toBeLessThan(CHEAT_FULL_GOLD);
    expect(ann.troops()).toBeGreaterThan(CHEAT_FULL_TROOPS * 0.99);
    expect(me.troops()).toBeLessThan(CHEAT_FULL_TROOPS / 2);
    me.removeGold(me.gold());
    run(2);
    expect(me.gold()).toBeGreaterThanOrEqual(CHEAT_FULL_GOLD);
  });

  test("back to normal clears every switch, the old ones too", () => {
    game.config().applySoloCheat("instant");
    game.config().applySoloCheat("unlock");
    game.config().applySoloCheat("troops");
    order({ do: "rules", rules: { invincible: "all", frozen: "all" } });
    expect(
      game.executions().some((e) => e instanceof CheatDirectorExecution),
    ).toBe(true);
    order({ do: "rules", rules: {}, reset: true });
    run(2);
    const gc = game.config().gameConfig();
    expect(gc.cheats).toBeUndefined();
    expect(gc.hostCheats).toBeUndefined();
    expect(gc.instantBuild).toBe(false);
    expect(
      game.executions().some((e) => e instanceof CheatDirectorExecution),
    ).toBe(false);
  });

  test("invincible: an attack under way stops, bombs do nothing", () => {
    game.addExecution(new AttackExecution(20_000, ann, "me", null));
    run(3);
    const post = me.buildUnit(UnitType.DefensePost, at(15, 30), {}, true);
    order({ do: "rules", rules: { invincible: "me" } });
    run(3);
    const land = me.numTilesOwned();
    run(30);
    expect(me.numTilesOwned()).toBeGreaterThanOrEqual(land);
    expect(ann.outgoingAttacks()).toHaveLength(0);
    game.addExecution(
      new NukeExecution(
        UnitType.AtomBomb,
        ann,
        at(15, 30),
        at(45, 30),
        -1,
        0,
        true,
        true,
      ),
    );
    run(80);
    expect(me.numTilesOwned()).toBeGreaterThanOrEqual(land);
    expect(post.isActive()).toBe(true);
    expect(ann.canAttackPlayer(me)).toBe(false);
    expect(me.canAttackPlayer(ann)).toBe(true);
  });

  test("nobody attacks me, or everyone does and leaves the others alone", () => {
    order({ do: "rules", rules: { aggro: "nobody" } });
    expect(ann.canAttackPlayer(me)).toBe(false);
    expect(ann.canAttackPlayer(bob)).toBe(true);
    order({ do: "rules", rules: { aggro: "everyone" } });
    expect(ann.canAttackPlayer(me)).toBe(true);
    expect(ann.canAttackPlayer(bob)).toBe(false);
    run(160);
    expect(ann.outgoingAttacks().some((a) => a.target() === me)).toBe(true);
  });

  test("a building anywhere, for anyone, at the level asked for", () => {
    expect(
      order({
        do: "place",
        player: "ann",
        unit: UnitType.City,
        tile: at(10, 10),
        level: 4,
        count: 1,
      }),
    ).toBe(null);
    const [city] = ann.units(UnitType.City);
    expect(city.level()).toBe(4);
    expect(city.isUnderConstruction()).toBe(false);
    expect(game.owner(at(10, 10))).toBe(ann);
    // Its plot, walled in by another country, stands.
    run(150);
    expect(city.owner()).toBe(ann);
    expect(city.isActive()).toBe(true);
    // Again on the same spot: a level more. Another kind: beside it.
    order({
      do: "place",
      player: "ann",
      unit: UnitType.City,
      tile: at(10, 10),
      level: 1,
      count: 1,
    });
    expect(city.level()).toBe(5);
    expect(
      order({
        do: "place",
        player: "ann",
        unit: UnitType.MissileSilo,
        tile: at(10, 10),
        level: 1,
        count: 1,
      }),
    ).toBe(null);
    const [silo] = ann.units(UnitType.MissileSilo);
    expect(game.manhattanDist(silo.tile(), city.tile())).toBeGreaterThan(3);
    expect(game.manhattanDist(silo.tile(), city.tile())).toBeLessThan(10);
  });

  test("several buildings at once, side by side", () => {
    order({
      do: "place",
      player: "me",
      unit: UnitType.DefensePost,
      tile: at(100, 100),
      level: 1,
      count: 9,
    });
    const posts = me.units(UnitType.DefensePost);
    expect(posts).toHaveLength(9);
    expect(new Set(posts.map((p) => p.tile())).size).toBe(9);
  });

  test("a brush gives land, takes it back, and hands over a country", () => {
    order({ do: "paint", player: "bob", tile: at(120, 120), radius: 6 });
    expect(game.owner(at(120, 120))).toBe(bob);
    order({ do: "paint", player: null, tile: at(120, 120), radius: 20 });
    expect(game.hasOwner(at(120, 120))).toBe(false);
    order({
      do: "paint",
      player: "me",
      tile: at(45, 30),
      radius: 1,
      whole: true,
    });
    expect(ann.isAlive()).toBe(false);
    expect(me.numTilesOwned()).toBeGreaterThanOrEqual(3600);
    // Land brings a dead country back, with an economy and a mind.
    run(5);
    order({ do: "paint", player: "ann", tile: at(45, 30), radius: 12 });
    run(20);
    expect(ann.isAlive()).toBe(true);
    expect(nationExecution(game, ann)).not.toBeNull();
    // (Walled in by one country, she is annexed a few seconds later.)
    const troops = ann.troops();
    run(10);
    expect(ann.troops()).toBeGreaterThan(troops);
  });

  test("what is clicked is changed: level, health, owner, end", () => {
    const city = ann.buildUnit(UnitType.City, at(45, 30), {}, true);
    const edit = (e: "level_up" | "level_down" | "hurt" | "heal") =>
      order({ do: "edit", unit: city.id(), edit: e });
    edit("level_up");
    expect(city.level()).toBe(2);
    edit("hurt");
    expect(city.isUnderConstruction()).toBe(true);
    edit("heal");
    expect(city.isUnderConstruction()).toBe(false);
    order({ do: "edit", unit: city.id(), edit: "own", player: "me" });
    expect(city.owner()).toBe(me);
    expect(city.isUnderConstruction()).toBe(false);
    expect(game.owner(at(45, 30))).toBe(me);
    edit("level_down");
    expect(city.level()).toBe(1);
    order({ do: "edit", unit: city.id(), edit: "destroy" });
    expect(city.isActive()).toBe(false);
    expect(order({ do: "edit", unit: city.id(), edit: "heal" })).toBe(
      "no_unit",
    );
  });

  test("a launcher is loaded at once, or always", () => {
    const silo = me.buildUnit(UnitType.MissileSilo, at(15, 30), {}, true);
    silo.launch();
    expect(silo.missileTimerQueue()).toHaveLength(1);
    order({ do: "edit", unit: silo.id(), edit: "reload" });
    expect(silo.missileTimerQueue()).toHaveLength(0);
    order({ do: "rules", rules: { ready: "me" } });
    silo.launch();
    run(1);
    expect(silo.missileTimerQueue()).toHaveLength(0);
    // Its EMP missiles too, and only for whom the switch is on.
    silo.noteEmpFired();
    expect(empReadyAt(game, silo)).toBe(0);
    order({ do: "rules", rules: { ready: "nations" } });
    expect(empReadyAt(game, silo)).toBeGreaterThan(game.ticks());
  });

  test("the truce that opens a game can be lifted, and put back", async () => {
    // The real rules: the tests' own know no truce.
    await world({}, EngineConfig);
    expect(ann.canAttackPlayer(me)).toBe(false);
    order({ do: "rules", rules: { noTruce: true } });
    expect(game.isSpawnImmunityActive()).toBe(false);
    expect(ann.canAttackPlayer(me)).toBe(true);
    expect(me.canAttackPlayer(ann)).toBe(true);
    order({ do: "rules", rules: {} });
    expect(ann.canAttackPlayer(me)).toBe(false);
  });

  test("war, peace, alliance and betrayal on order", () => {
    const pact = (p: "war" | "peace" | "alliance" | "betray" | "offer") =>
      order({ do: "pact", a: "ann", b: "bob", pact: p });
    expect(pact("alliance")).toBe(null);
    expect(ann.isAlliedWith(bob)).toBe(true);
    expect(pact("betray")).toBe(null);
    expect(ann.isAlliedWith(bob)).toBe(false);
    expect(ann.isTraitor()).toBe(true);
    expect(pact("war")).toBe(null);
    run(3);
    expect(ann.outgoingAttacks().some((a) => a.target() === bob)).toBe(true);
    expect(pact("peace")).toBe(null);
    expect(game.wars().atPeace(ann, bob)).toBe(true);
    run(3);
    expect(ann.outgoingAttacks()).toHaveLength(0);
    // War again, whatever was signed.
    pact("war");
    expect(game.wars().atPeace(ann, bob)).toBe(false);
    expect(order({ do: "pact", a: "bob", b: "me", pact: "offer" })).toBe(null);
    expect(game.wars().offersTo(me)).toHaveLength(1);
    expect(order({ do: "pact", a: "me", b: "me", pact: "war" })).toBe("same");
  });

  test("an order to attack is carried out, across a pact", () => {
    game.createAlliance(ann, bob);
    expect(
      order({
        do: "attack",
        player: "ann",
        attack: "attack",
        tile: at(70, 30),
        share: 0.5,
        count: 1,
      }),
    ).toBe(null);
    run(5);
    expect(ann.isAlliedWith(bob)).toBe(false);
    expect(ann.outgoingAttacks().some((a) => a.target() === bob)).toBe(true);
    expect(
      order({
        do: "attack",
        player: "ann",
        attack: "atom",
        tile: at(15, 30),
        share: 0,
        count: 3,
      }),
    ).toBe(null);
    const bombs = new Set<number>();
    for (let i = 0; i < 20; i++) {
      run(1);
      ann.units(UnitType.AtomBomb).forEach((b) => bombs.add(b.id()));
    }
    expect(bombs.size).toBe(3);
    expect(
      order({
        do: "attack",
        player: "ann",
        attack: "mirv",
        tile: at(15, 30),
        share: 0,
        count: 1,
      }),
    ).toBe(null);
    run(5);
    expect(ann.units(UnitType.MIRV)).toHaveLength(1);
  });

  test("an EMP missile on order: a launcher is found, the building goes out", () => {
    const emp = () =>
      order({
        do: "attack",
        player: "ann",
        attack: "emp",
        // Beside the building: the nearest one is meant.
        tile: at(20, 40),
        share: 0,
        count: 1,
      });
    expect(emp()).toBe("no_target");
    const city = me.buildUnit(UnitType.City, at(10, 30), {}, true);
    expect(ann.units()).toHaveLength(0);
    expect(emp()).toBe(null);
    run(60);
    expect(city.isDisabled()).toBe(true);
    // Not twice in a row, whatever the panel says.
    expect(emp()).toBe("sheltered");
  });

  test("a building switched off, then on again", () => {
    const city = ann.buildUnit(UnitType.City, at(45, 30), {}, true);
    const edit = (e: "switch_off" | "switch_on") =>
      order({ do: "edit", unit: city.id(), edit: e });
    edit("switch_off");
    expect(city.isDisabled()).toBe(true);
    // Clicked again with the same building in hand: it grows all the same.
    order({
      do: "place",
      player: "ann",
      unit: UnitType.City,
      tile: at(45, 30),
      level: 2,
      count: 1,
    });
    expect(city.level()).toBe(3);
    edit("switch_on");
    expect(city.isDisabled()).toBe(false);
    const bomber = ann.buildUnit(
      UnitType.Bomber,
      at(45, 30),
      { targetUnit: city },
      true,
    );
    expect(order({ do: "edit", unit: bomber.id(), edit: "switch_off" })).toBe(
      "no_unit",
    );
  });

  test("an order to attack who can't be attacked says so", () => {
    const strike = () =>
      order({
        do: "attack",
        player: "ann",
        attack: "attack",
        tile: at(15, 30),
        share: 0.5,
        count: 1,
      });
    order({ do: "rules", rules: { invincible: "me" } });
    expect(strike()).toBe("shielded");
    order({ do: "rules", rules: { aggro: "nobody" } });
    expect(strike()).toBe("shielded");
    order({ do: "rules", rules: {} });
    expect(strike()).toBe(null);
  });

  test("the difficulty changes in the middle of a game", () => {
    order({ do: "difficulty", difficulty: Difficulty.Impossible });
    expect(game.config().gameConfig().difficulty).toBe(Difficulty.Impossible);
  });

  test("a frozen nation stands still, the others go on", () => {
    order({ do: "rules", rules: { frozen: ["ann"] } });
    expect(game.config().isCheatFrozen(ann)).toBe(true);
    expect(game.config().isCheatFrozen(bob)).toBe(false);
    order({ do: "rules", rules: { frozen: "all" } });
    expect(game.config().isCheatFrozen(bob)).toBe(true);
    expect(game.config().isCheatFrozen(me)).toBe(false);
  });

  test("a nation's mind plays my country, then hands it back", () => {
    order({ do: "rules", rules: { autoplay: true } });
    run(2);
    expect(nationExecution(game, me)).not.toBeNull();
    order({ do: "rules", rules: {} });
    run(2);
    expect(nationExecution(game, me)).toBeNull();
  });

  test("I move into another country, mine goes on as a nation", () => {
    game.takeoverPlayer(me, "client01");
    expect(order({ do: "play_as", player: "bob" })).toBe(null);
    expect(bob.type()).toBe(PlayerType.Human);
    expect(bob.clientID()).toBe("client01");
    expect(me.type()).toBe(PlayerType.Nation);
    expect(me.clientID()).toBe(null);
    run(10);
    expect(nationExecution(game, me)).not.toBeNull();
    expect(nationExecution(game, bob)).toBeNull();
    expect(order({ do: "play_as", player: "ann" }, bob)).toBe(null);
    expect(ann.type()).toBe(PlayerType.Human);
    expect(bob.type()).toBe(PlayerType.Nation);
  });

  test("the country I leave goes back to being the nation it stands for", () => {
    game.takeoverPlayer(me, "client01");
    const leaves = { name: "Tunisia", flag: "tn" };
    expect(order({ do: "play_as", player: "bob", leaves })).toBe(null);
    expect(me.name()).toBe("Tunisia");
    expect(me.info().nationFlag).toBe("tn");
    // The second one was a nation already: it keeps its own name.
    bob.setPlayerInfo(
      new PlayerInfo(
        "Chad",
        PlayerType.Human,
        "client01",
        "bob",
        false,
        null,
        [],
        null,
        "td",
      ),
    );
    expect(order({ do: "play_as", player: "ann", leaves }, bob)).toBe(null);
    expect(bob.name()).toBe("Chad");
    expect(bob.info().nationFlag).toBe("td");
  });

  test("a loss on order, then back to life where I choose", () => {
    expect(order({ do: "end", how: "lose" })).toBe(null);
    run(2);
    expect(me.isAlive()).toBe(false);
    expect(order({ do: "revive", player: "me", tile: at(150, 150) })).toBe(
      null,
    );
    run(20);
    expect(me.isAlive()).toBe(true);
    expect(game.owner(at(150, 150))).toBe(me);
    expect(me.troops()).toBeGreaterThan(100_000);
    expect(me.gold()).toBeGreaterThan(1_000_000n);
  });

  test("a world event where I choose, in a game that has none", async () => {
    await world({
      gameMap: GameMapType.World4000,
      worldEvents: false,
      seasons: false,
    });
    const kind = WorldEventKind.Heatwave;
    expect(order({ do: "event", kind, tile: at(40, 40) })).toBe(null);
    expect(worldEvents(game)).toHaveLength(1);
    expect(worldEvents(game)[0].tile).toBe(at(40, 40));
    expect(order({ do: "event", kind })).toBe("running");
    // It goes through its whole life, and nothing else comes after it.
    const { endAt } = worldEvents(game)[0];
    while (game.ticks() <= endAt + 1) game.executeNextTick();
    expect(worldEvents(game)).toHaveLength(0);
    run(WORLD_EVENT_FIRST_SECONDS * 10);
    expect(worldEvents(game)).toHaveLength(0);
    // The next one asked for finds the first one's place.
    expect(order({ do: "event", kind, tile: at(50, 50) })).toBe(null);
    expect(
      game.executions().filter((e) => e instanceof WorldEventsExecution),
    ).toHaveLength(1);
  });

  test("no world event but on the Earth", () => {
    expect(order({ do: "event", kind: WorldEventKind.Heatwave })).toBe(
      "no_event",
    );
  });

  test("a win on order", () => {
    game.addExecution(new WinCheckExecution());
    let winner: AllPlayersStats | null = null;
    const setWinner = game.setWinner.bind(game);
    game.setWinner = (who, stats) => {
      winner = stats;
      setWinner(who, stats);
    };
    expect(order({ do: "end", how: "win" })).toBe(null);
    expect(winner).not.toBeNull();
    expect(game.getWinner()).toBe(me);
  });

  test("wars and bombs fill the world", () => {
    expect(order({ do: "crowd", crowd: "wars", amount: 1 })).toBe(null);
    run(3);
    expect([ann, bob].some((p) => p.outgoingAttacks().length > 0)).toBe(true);
    expect(order({ do: "crowd", crowd: "bombs", amount: 3 })).toBe(null);
  });

  test("reading a mind changes nothing", () => {
    const mind = nationMind(game, ann);
    expect(mind.thinks).toBeNull();
    expect(mind.tiles).toBe(ann.numTilesOwned());
    expect(mind.maxTroops).toBe(game.config().maxTroops(ann));
  });

  test("orders during the spawn phase", async () => {
    game = await setup(
      "big_plains",
      {},
      [playerInfo("me", PlayerType.Human)],
      undefined,
      undefined,
      false,
    );
    me = game.player("me");
    expect(order({ do: "rules", rules: { unlock: "me" } })).toBe(null);
    expect(order({ do: "end", how: "win" })).toBe("spawning");
    expect(
      order({
        do: "place",
        player: "me",
        unit: UnitType.City,
        tile: at(10, 10),
        level: 1,
        count: 1,
      }),
    ).toBe("spawning");
  });

  test("a game with everything on survives a save", async () => {
    order({
      do: "rules",
      rules: {
        gold: "all",
        troops: "me",
        ready: "all",
        invincible: "me",
        autoplay: true,
        aggro: "everyone",
        frozen: ["bob"],
      },
    });
    order({ do: "troops", player: "ann", amount: 5e7 });
    game.addExecution(
      new CheatOrderExecution(
        me,
        {
          do: "attack",
          player: "ann",
          attack: "mirv",
          tile: at(70, 30),
          share: 0,
          count: 1,
        },
        GAME,
      ),
    );
    run(3);
    await expectSnapshotRoundTrip(game, "big_plains");
  });
});
