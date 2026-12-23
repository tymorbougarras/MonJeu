/** SovNation: what the wheel says of an order to the fleet, before the click. */

import type {
  FleetAsk,
  FleetCount,
  FleetOrder,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { seaFirePercent } from "@sovnation/engine-lib/game/SeaRules";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { FleetOrderExecution } from "@sovnation/engine/execution/fleet/FleetOrderExecution";
import { forecastFleet } from "@sovnation/engine/execution/fleet/Forecast";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import type { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { setup } from "./util/Setup";
import { declareWar, executeTicks } from "./util/utils";

/** On the small map of the tests, the first passage is out in the Atlantic. */
const PASSAGE = { x: 720, y: 340 };
vi.mock("@sovnation/engine-lib/game/Passages", async (original) => ({
  ...(await original<typeof import("@sovnation/engine-lib/game/Passages")>()),
  passageTiles: (map: Game) => [map.ref(PASSAGE.x, PASSAGE.y)],
  passageAt: (map: Game, tile: TileRef) =>
    map.euclideanDistSquared(tile, map.ref(PASSAGE.x, PASSAGE.y)) <= 80 * 80
      ? 0
      : null,
}));

let game: Game;
let me: Player;
let foe: Player;
const at = (x: number, y: number): TileRef => game.ref(x, y);

/** Off the coast of West Africa, which runs from north to south here. */
const BORDER = 390;
beforeEach(async () => {
  game = await setup(
    "world",
    { infiniteGold: true, instantBuild: true, infiniteTroops: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("foe", PlayerType.Human, null, "foe_id"),
    ],
  );
  me = game.player("me_id");
  foe = game.player("foe_id");
  for (let y = 340; y < 440; y++) {
    for (let x = 830; x < 930; x++) {
      if (game.isLand(at(x, y))) (y < BORDER ? me : foe).conquer(at(x, y));
    }
  }
});

function shore(p: Player, y: number): TileRef {
  for (let x = 830; x < 900; x++) {
    if (game.isShore(at(x, y)) && game.owner(at(x, y)) === p) return at(x, y);
  }
  throw new Error("no shore there");
}

function ship(p: Player, x: number, y: number, type = UnitType.Warship): Unit {
  const tile = at(x, y);
  const u = p.buildUnit(type as UnitType.Warship, tile, { patrolTile: tile });
  if (type === UnitType.Warship) game.addExecution(new WarshipExecution(u));
  return u;
}
const fleet = (n: number) =>
  Array.from({ length: n }, (_, i) => ship(me, 800 - i * 12, 360));

const ask = (
  order: FleetOrder,
  tile: TileRef,
  ships: FleetCount = [2, 0, 0],
  more: Partial<FleetAsk> = {},
) => forecastFleet(game, me, { order, tile, ships, ...more });

describe("a refusal", () => {
  test("is the engine's own", () => {
    expect(ask("send", at(700, 380)).refusal).toBe("no_ships");
    fleet(2);
    expect(ask("send", at(700, 380), [0, 0, 0]).refusal).toBe("no_ships");
    expect(ask("support", at(900, 420)).refusal).toBe("not_at_war");
    expect(ask("land", at(700, 380)).refusal).toBe("no_beach");
    expect(ask("hold", at(500, 700)).refusal).toBe("no_passage");
    expect(ask("hunt", at(740, 380), [2, 0, 0], { prey: 999 }).refusal).toBe(
      "no_way",
    );
  });
});

describe("the ships", () => {
  test("are those that go, and take that long", () => {
    const [a, b] = fleet(3);
    const there = at(560, 420);
    b.modifyHealth(-Math.floor(b.maxHealth() * 0.8));
    const said = ask("send", there, [3, 0, 0]);
    expect(said.refusal).toBeNull();
    expect(said.ships).toEqual([2, 0, 0]);
    expect(said.mending).toBe(1);

    game.addExecution(
      new FleetOrderExecution(me, {
        order: "send",
        tile: there,
        ships: [3, 0, 0],
      }),
    );
    executeTicks(game, 2);
    const near = () =>
      Math.min(
        ...me
          .units(UnitType.Warship)
          .map((s) => game.euclideanDistSquared(s.tile(), said.place)),
      );
    let ticks = 2;
    while (near() > 20 * 20 && ticks < 2000) {
      executeTicks(game, 5);
      ticks += 5;
    }
    expect(Math.abs(ticks - said.ticks) / ticks).toBeLessThan(0.25);
    expect(a.missionId()).toBe(1);
  });

  test("on another mission are told to leave it, not those of the same", () => {
    fleet(3);
    const there = at(700, 380);
    game.addExecution(
      new FleetOrderExecution(me, {
        order: "send",
        tile: there,
        ships: [2, 0, 0],
      }),
    );
    executeTicks(game, 2);
    expect(ask("send", there, [3, 0, 0]).leaving).toBe(0);
    expect(ask("hunt", there, [1, 0, 0]).leaving).toBe(0);
    expect(ask("hunt", there, [3, 0, 0]).leaving).toBe(2);
  });

  test("that sink one are picked by the engine", () => {
    fleet(5);
    const prey = ship(foe, 640, 400);
    const said = ask("hunt", prey.tile(), [0, 0, 0], { prey: prey.id() });
    expect(said.ships).toEqual([2, 0, 0]);
    ship(foe, 645, 405);
    ship(foe, 650, 400);
    const escorted = ask("hunt", prey.tile(), [0, 0, 0], { prey: prey.id() });
    expect(escorted.ships).toEqual([4, 0, 0]);
  });
});

describe("what it brings", () => {
  test("the army goes faster with ships off its front", () => {
    fleet(4);
    declareWar(game, me, foe);
    // Nobody fights yet: they shell the coast.
    foe.buildUnit(UnitType.Port, shore(foe, 425), {});
    expect(ask("support", at(900, 420)).fire).toBeUndefined();

    game.addExecution(new AttackExecution(20_000, me, foe.id()));
    executeTicks(game, 3);
    const of = (n: number) => ask("support", at(900, 420), [n, 0, 0]).fire;
    expect(of(3)).toEqual({
      percent: seaFirePercent(3, 0),
      defending: false,
    });
    ship(foe, 818, 395);
    expect(of(3)?.percent).toBe(seaFirePercent(3, 1));
  });

  test("and holds better when it is attacked", () => {
    fleet(3);
    declareWar(game, me, foe);
    game.addExecution(new AttackExecution(20_000, foe, me.id()));
    executeTicks(game, 3);
    expect(ask("support", at(900, 420), [3, 0, 0]).fire).toEqual({
      percent: seaFirePercent(0, 3),
      defending: true,
    });
  });

  test("a landing says which guns it silences, and its boats", () => {
    fleet(3);
    const beach = shore(foe, 420);
    expect(ask("land", beach)).toMatchObject({ guns: 0, boats: 3 });
    foe.buildUnit(UnitType.CoastalBattery, shore(foe, 425), {});
    expect(ask("land", beach).guns).toBe(1);
  });

  test("a landing out of the boats' reach takes a carrier along", () => {
    fleet(2);
    // Nothing of mine opens that shore, but a carrier near it.
    vi.spyOn(me, "continents").mockReturnValue(0);
    const beach = shore(foe, 420);
    expect(ask("land", beach, [2, 0, 0]).refusal).toBe("no_carrier");
    ship(me, 480, 372, UnitType.AircraftCarrier);
    expect(ask("land", beach, [2, 0, 1])).toMatchObject({
      refusal: null,
      ships: [2, 0, 1],
    });
  });

  test("a passage says who pays there, and how much", () => {
    fleet(2);
    const port = foe.buildUnit(UnitType.Port, shore(foe, 425), {});
    for (const dx of [0, 5, 60]) {
      const merchant = foe.buildUnit(
        UnitType.TradeShip,
        at(PASSAGE.x + dx, PASSAGE.y),
        { targetUnit: port },
      );
      merchant.setVoyage(400);
    }
    const said = ask("hold", at(730, 350));
    expect(said).toMatchObject({ refusal: null, passage: 0, merchants: 2 });
    expect(said.toll).toBe(
      Math.floor(Number(game.config().tradeShipGold(400, foe)) / 4),
    );
    // An enemy's are taken, not taxed.
    declareWar(game, me, foe);
    expect(ask("hold", at(730, 350)).merchants).toBe(0);
  });

  test("a hunt counts the enemies in sight", () => {
    fleet(2);
    ship(foe, 640, 400);
    // Under the water, nobody is told of it.
    ship(foe, 650, 400, UnitType.Submarine).setTargetable(false);
    ship(foe, 400, 400);
    expect(ask("hunt", at(660, 400)).enemies).toBe(0);
    declareWar(game, me, foe);
    expect(ask("hunt", at(660, 400)).enemies).toBe(1);
  });
});

test("asking changes nothing of the game", () => {
  fleet(4);
  declareWar(game, me, foe);
  game.addExecution(new AttackExecution(20_000, me, foe.id()));
  executeTicks(game, 5);
  const hash = () => (game as unknown as { hash(): number }).hash();
  const before = hash();
  for (const order of ["send", "support", "land", "hold", "hunt"] as const) {
    ask(order, shore(foe, 420));
  }
  expect(hash()).toBe(before);
  expect(me.fleetMissions).toHaveLength(0);
});
