import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  LEFTOVER_MAX_TILES,
  leftoverCaptor,
} from "@sovnation/engine/execution/Leftovers";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import { ArmyField } from "@sovnation/engine/game/ArmyField";
import { Game, Player } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test } from "vitest";
import { setup } from "../../util/Setup";
import { TestConfig } from "../../util/TestConfig";
import { executeTicks } from "../../util/utils";

let game: Game;
let owner: Player;
let invader: Player;

function rect(p: Player, x0: number, y0: number, x1: number, y1: number) {
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) p.conquer(game.ref(x, y));
  }
}

// Land is x 0-7, sea from x 8 on, 16 rows. The owner keeps its main piece in
// the north (rows 0-4) and a beach of nine tiles (x 5-7, rows 9-11); the
// invader takes everything between and around them.
const beach = { x0: 5, y0: 9, x1: 7, y1: 11 };

function beachOwner(): Player {
  return game.owner(game.ref(7, 10)) as Player;
}

/** The invader marches in: it takes the land around the beach from the owner. */
function invade() {
  rect(owner, 0, 0, 7, 15);
  rect(invader, 0, 5, 7, 8);
  rect(invader, 0, 9, 4, 11);
  rect(invader, 0, 12, 7, 15);
}

async function start(type = PlayerType.Nation) {
  game = await setup("half_land_half_ocean", { infiniteGold: true }, [
    new PlayerInfo("owner", type, null, "owner_id"),
    new PlayerInfo("invader", PlayerType.Human, null, "invader_id"),
  ]);
  owner = game.player("owner_id");
  invader = game.player("invader_id");
  owner.addTroops(1_000);
  invader.addTroops(1_000);
}

describe("the crumbs an invasion leaves along the water", () => {
  beforeEach(async () => {
    await start();
  });

  /** Runs the owner's upkeep, and has its pieces checked. */
  function check() {
    game.addExecution(new PlayerExecution(owner));
    recheck();
  }

  /** Pieces are checked again once the owner's land changed: touch it. */
  function recheck() {
    executeTicks(game, 25);
    owner.conquer([...owner.tiles()][0]);
    executeTicks(game, 25);
  }

  test("a beach cut off from its country falls to the invader", () => {
    invade();
    expect(beachOwner()).toBe(owner);
    check();
    expect(beachOwner()).toBe(invader);
    // The main piece, on the water too, is still there to be fought for.
    expect(owner.numTilesOwned()).toBe(40);
  });

  test("the last land of a country never falls by itself, however small", () => {
    invade();
    rect(invader, 0, 0, 7, 4);
    check();
    expect(owner.numTilesOwned()).toBe(9);
  });

  test("a colony in peacetime stays", () => {
    // Nobody took anything from anybody.
    rect(owner, 0, 0, 7, 4);
    rect(owner, beach.x0, beach.y0, beach.x1, beach.y1);
    rect(invader, 0, 5, 7, 8);
    rect(invader, 0, 9, 4, 11);
    rect(invader, 0, 12, 7, 15);
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("the bridgehead of a landing stays: its owner is the one who took land", () => {
    rect(owner, 0, 0, 7, 4);
    rect(invader, 0, 5, 7, 15);
    rect(owner, beach.x0, beach.y0, beach.x1, beach.y1);
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("a beach next to free land stays", () => {
    invade();
    game.player("invader_id").relinquish(game.ref(7, 8));
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("an ally takes nothing", () => {
    invade();
    invader.createAllianceRequest(owner)!.accept();
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("nothing falls under the opening truce", () => {
    invade();
    (game.config() as TestConfig).setNationSpawnImmunityDuration(10_000);
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("a defence post holds the beach", () => {
    invade();
    owner.buildUnit(UnitType.DefensePost, game.ref(6, 10), {});
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("a beach its owner attacks from stays as long as the attack lasts", () => {
    invade();
    const attack = owner.createAttack(
      invader,
      100,
      null,
      new Set([game.ref(4, 10)]),
    );
    check();
    expect(beachOwner()).toBe(owner);

    attack.delete();
    recheck();
    expect(beachOwner()).toBe(invader);
  });

  test("a boat on its way there holds the beach", () => {
    invade();
    owner.buildUnit(UnitType.TransportShip, game.ref(12, 3), {
      troops: 10,
      targetTile: game.ref(7, 10),
    });
    check();
    expect(beachOwner()).toBe(owner);
  });

  test("a real army standing there holds the beach, a few men don't", () => {
    invade();
    const tiles = [...owner.tiles()].filter((t) => game.y(t) >= 9);
    const field = new ArmyField(game);
    field.ensureLand();
    const { rest } = field.field(owner);
    // The beach is all the owner has in its cell (rows 8-15).
    const cell = field.cellOf(game.ref(7, 10));
    rest.set(cell, invader.troops() * 0.05);
    expect(leftoverCaptor(game, owner, tiles)).toBe(invader);
    rest.set(cell, invader.troops() * 0.2);
    expect(leftoverCaptor(game, owner, tiles)).toBeNull();
  });
});

describe("which invader, and how much land", () => {
  beforeEach(async () => {
    game = await setup("plains", { infiniteGold: true }, [
      new PlayerInfo("owner", PlayerType.Nation, null, "owner_id"),
      new PlayerInfo("invader", PlayerType.Human, null, "invader_id"),
      new PlayerInfo("third", PlayerType.Nation, null, "third_id"),
    ]);
    owner = game.player("owner_id");
    invader = game.player("invader_id");
  });

  const pieceAt = (x0: number, y0: number, x1: number, y1: number) =>
    [...owner.tiles()].filter(
      (t) =>
        game.x(t) >= x0 &&
        game.x(t) <= x1 &&
        game.y(t) >= y0 &&
        game.y(t) <= y1,
    );

  test(`up to ${LEFTOVER_MAX_TILES} tiles, no more`, () => {
    rect(owner, 10, 10, 40, 40);
    rect(invader, 10, 10, 40, 40);
    rect(owner, 20, 20, 29, 29);
    rect(owner, 60, 60, 80, 80);
    rect(invader, 60, 60, 80, 80);
    expect(leftoverCaptor(game, owner, pieceAt(20, 20, 29, 29))).toBe(invader);
    owner.conquer(game.ref(30, 20));
    expect(leftoverCaptor(game, owner, pieceAt(20, 20, 30, 29))).toBeNull();
  });

  test("the one attacking hardest takes it, else the longest border", () => {
    const third = game.player("third_id");
    rect(owner, 10, 10, 30, 30);
    rect(invader, 10, 10, 30, 24);
    rect(third, 10, 25, 30, 30);
    // 4 x 4: three sides against the invader, one against the third country.
    rect(owner, 18, 21, 21, 24);
    const piece = pieceAt(18, 21, 21, 24);
    expect(leftoverCaptor(game, owner, piece)).toBe(invader);
    third.createAttack(owner, 500, null, new Set());
    expect(leftoverCaptor(game, owner, piece)).toBe(third);
  });
});

// Land is x 0-7, sea from x 8 on. The owner's main piece (rows 0-1) touches the
// invader (rows 2-5); its other one (rows 9-11) stands alone, as an islet does.
describe("a country beaten while it keeps an islet", () => {
  const islet = () => game.owner(game.ref(7, 10)) as Player;
  const fallen = (from: number) =>
    told.slice(from).filter((u) => u.conqueredId === owner.id()).length;
  let told: { conqueredId: string }[];

  async function beaten(type: PlayerType, prepare: () => void = () => {}) {
    await start(type);
    rect(owner, 0, 0, 7, 1);
    rect(owner, beach.x0, beach.y0, beach.x1, beach.y1);
    rect(invader, 0, 2, 7, 5);
    owner.buildUnit(UnitType.Port, game.ref(7, 10), {});
    owner.buildUnit(UnitType.Warship, game.ref(12, 10), {
      patrolTile: game.ref(12, 10),
    });
    owner.addGold(1_000n);
    prepare();
    game.addExecution(new PlayerExecution(owner));
    executeTicks(game, 2);
    told = [];
    attack();
  }

  /** Until the invader's troops have done all they can. */
  function attack() {
    invader.addTroops(500_000);
    game.addExecution(
      new AttackExecution(400_000, invader, owner.id(), null, false),
    );
    for (let i = 0; i < 60; i++) {
      told.push(...game.executeNextTick()[GameUpdateType.ConquestEvent]);
    }
  }

  test("falls whole, once, and its fleet with it", async () => {
    await beaten(PlayerType.Nation);
    expect(owner.isAlive()).toBe(false);
    expect(islet()).toBe(invader);
    expect(fallen(0)).toBe(1);
    expect(owner.units()).toHaveLength(0);
  });

  test("lives on, and nobody says it fell, when it holds the islet", async () => {
    await beaten(PlayerType.Nation, () =>
      owner.buildUnit(UnitType.DefensePost, game.ref(6, 10), {}),
    );
    expect(owner.numTilesOwned()).toBe(9);
    expect(game.owner(game.ref(0, 0))).toBe(invader);
    expect(fallen(0)).toBe(0);
    expect(owner.gold()).toBeGreaterThanOrEqual(1_000n);
    expect(owner.units(UnitType.Warship)).toHaveLength(1);

    // Reached at last, it falls, and that is told once.
    rect(invader, 0, 6, 7, 8);
    attack();
    expect(owner.isAlive()).toBe(false);
    expect(fallen(0)).toBe(1);
  });

  test("a person keeps the islet, to come back from it", async () => {
    await beaten(PlayerType.Human);
    expect(owner.numTilesOwned()).toBe(9);
    expect(fallen(0)).toBe(0);
  });
});
