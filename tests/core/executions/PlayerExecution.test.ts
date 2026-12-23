import {
  PlayerInfo,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { PlayerImpl } from "@sovnation/engine/game/PlayerImpl";
import { readFileSync } from "fs";
import { vi } from "vitest";
import { setup } from "../../util/Setup";
import { expectSnapshotRoundTrip } from "../../util/Snapshot";
import { executeTicks } from "../../util/utils";

let game: Game;
let player: Player;
let otherPlayer: Player;

describe("PlayerExecution", () => {
  beforeEach(async () => {
    game = await setup(
      "big_plains",
      { infiniteGold: true, instantBuild: true },
      [
        new PlayerInfo("player", PlayerType.Human, "client_id1", "player_id"),
        new PlayerInfo("other", PlayerType.Human, "client_id2", "other_id"),
      ],
    );

    player = game.player("player_id");
    otherPlayer = game.player("other_id");

    game.addExecution(new PlayerExecution(player));
    game.addExecution(new PlayerExecution(otherPlayer));
  });

  test("DefensePost lv. 1 is destroyed when tile owner changes", () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    const defensePost = player.buildUnit(UnitType.DefensePost, tile, {});

    game.executeNextTick();
    expect(game.unitCount(UnitType.DefensePost)).toBe(1);
    expect(defensePost.level()).toBe(1);

    otherPlayer.conquer(tile);
    executeTicks(game, 2);

    expect(game.unitCount(UnitType.DefensePost)).toBe(0);
  });

  test("DefensePost lv. 2+ is destroyed when tile owner changes", () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    const defensePost = player.buildUnit(UnitType.DefensePost, tile, {});
    defensePost.increaseLevel();

    expect(defensePost.level()).toBe(2);
    expect(game.unitCount(UnitType.DefensePost)).toBe(2); // unitCount sums levels
    expect(player.units(UnitType.DefensePost)).toHaveLength(1);
    expect(defensePost.isActive()).toBe(true);

    otherPlayer.conquer(tile);
    executeTicks(game, 2);

    expect(game.unitCount(UnitType.DefensePost)).toBe(0);
    expect(defensePost.isActive()).toBe(false);
  });

  test("Non-DefensePost structures are transferred (not downgraded) when tile owner changes", () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    const city = player.buildUnit(UnitType.City, tile, {});

    expect(game.unitCount(UnitType.City)).toBe(1);
    expect(city.level()).toBe(1);
    expect(city.owner()).toBe(player);
    expect(city.isActive()).toBe(true);

    otherPlayer.conquer(tile);
    executeTicks(game, 2);

    expect(game.unitCount(UnitType.City)).toBe(1);
    expect(city.level()).toBe(1);
    expect(city.owner()).toBe(otherPlayer);
    expect(city.isActive()).toBe(true);
  });

  test("both sides are told of a building that changes hands", () => {
    const told = vi.spyOn(game, "displayMessage");
    const heard = () =>
      told.mock.calls.map(([message, , to, , params, , about, at]) => [
        message,
        to,
        params?.unit,
        about,
        at,
      ]);
    const [mine, post] = [game.ref(50, 50), game.ref(52, 50)];
    player.conquer(mine);
    player.conquer(post);
    player.buildUnit(UnitType.SAMLauncher, mine, {});
    player.buildUnit(UnitType.DefensePost, post, {});
    executeTicks(game, 3);
    expect(told).not.toHaveBeenCalled();

    otherPlayer.conquer(mine);
    executeTicks(game, 2);
    const sam = "unit_type.sam_launcher";
    expect(heard()).toEqual([
      ["events_display.building_lost", "player_id", sam, "other_id", mine],
      ["events_display.building_taken", "other_id", sam, "player_id", mine],
    ]);

    // Nobody takes a defense post: it falls.
    told.mockClear();
    otherPlayer.conquer(post);
    executeTicks(game, 2);
    expect(heard()).toEqual([
      [
        "events_display.building_lost",
        "player_id",
        "unit_type.defense_post",
        "other_id",
        post,
      ],
    ]);
  });

  test("every building has a name to be told by", () => {
    const names = JSON.parse(
      readFileSync("resources/lang/en.json", "utf8"),
    ).unit_type;
    for (const type of Structures.types) {
      expect(names).toHaveProperty(type.toLowerCase().replace(/ /g, "_"));
    }
  });

  test("a structure goes with its land however long after it was built", () => {
    // Both hold land enough for the last tile to change hands freely.
    for (let x = 40; x < 60; x++) {
      for (let y = 40; y < 60; y++) {
        (y < 50 ? player : otherPlayer).conquer(game.ref(x, y));
      }
    }
    const tile = game.ref(50, 49);
    const city = player.buildUnit(UnitType.City, tile, {});
    // Quiet ticks, then land won and other land lost: the city stays.
    executeTicks(game, 5);
    player.conquer(game.ref(50, 50));
    otherPlayer.conquer(game.ref(59, 49));
    executeTicks(game, 5);
    expect(city.owner().id()).toBe(player.id());

    otherPlayer.conquer(tile);
    executeTicks(game, 2);
    expect(city.owner().id()).toBe(otherPlayer.id());

    // And back again, after quiet ticks under its new owner.
    executeTicks(game, 5);
    player.conquer(tile);
    executeTicks(game, 2);
    expect(city.owner().id()).toBe(player.id());
  });

  test("a structure taken without its land goes back to who holds it", () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    otherPlayer.conquer(game.ref(60, 60));
    const city = player.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 5);

    otherPlayer.captureUnit(city);
    executeTicks(game, 2);
    expect(city.owner().id()).toBe(player.id());
  });

  test("a structure goes down with land that nobody holds any more", () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    player.conquer(game.ref(52, 50));
    const city = player.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 5);

    player.relinquish(tile);
    executeTicks(game, 2);
    expect(city.isActive()).toBe(false);
  });

  test("land lost just before a save takes its structure along after it", async () => {
    const tile = game.ref(50, 50);
    player.conquer(tile);
    player.conquer(game.ref(52, 50));
    otherPlayer.conquer(game.ref(60, 60));
    const city = player.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 5);

    otherPlayer.conquer(tile);
    const restored = await expectSnapshotRoundTrip(game, "big_plains");
    executeTicks(restored, 2);
    expect(restored.unit(city.id())?.owner().id()).toBe(otherPlayer.id());
  });

  test("a post nothing could destroy falls once something can", () => {
    const tile = game.ref(50, 50);
    for (let x = 40; x < 60; x++) player.conquer(game.ref(x, 50));
    otherPlayer.conquer(game.ref(60, 60));
    const post = player.buildUnit(UnitType.DefensePost, tile, {});
    game.config().setCheats({ invincible: "all" });
    otherPlayer.conquer(tile);
    executeTicks(game, 5);
    expect(post.isActive()).toBe(true);

    game.config().setCheats({});
    executeTicks(game, 5);
    // Any land lost has it looked at again, not only its own.
    otherPlayer.conquer(game.ref(59, 50));
    executeTicks(game, 2);
    expect(post.isActive()).toBe(false);
  });

  test("the lists by type follow every unit that comes, goes or changes hands", () => {
    const types = [UnitType.City, UnitType.DefensePost, UnitType.Warship];
    const me = player as PlayerImpl;
    const both = [me, otherPlayer as PlayerImpl];
    const check = () => {
      for (const p of both) {
        for (const type of types) {
          expect(p.unitsOfType(type)).toEqual(
            [...p.units()].filter((u) => u.type() === type),
          );
        }
      }
    };
    for (let x = 40; x < 60; x++) player.conquer(game.ref(x, 50));
    check();
    const cities = [42, 46, 50, 54].map((x) =>
      player.buildUnit(UnitType.City, game.ref(x, 50), {}),
    );
    check();
    const listed = me.unitsOfType(UnitType.City);
    const post = player.buildUnit(UnitType.DefensePost, game.ref(58, 50), {});
    check();
    // A post more makes no new list of cities.
    expect(me.unitsOfType(UnitType.City)).toBe(listed);

    otherPlayer.captureUnit(cities[1]);
    check();
    cities[2].delete(false);
    check();
    post.delete(false);
    otherPlayer.buildUnit(UnitType.City, game.ref(41, 50), {});
    player.captureUnit(cities[1]);
    check();
    expect(me.unitsOfType(UnitType.City)).toEqual([
      cities[0],
      cities[3],
      cities[1],
    ]);
    // A list once given is never changed after.
    expect(listed).toEqual(cities);
  });
});
