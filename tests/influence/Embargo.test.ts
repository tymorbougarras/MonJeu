import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_SAFE_TICKS,
  INFLUENCE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { AirliftExecution } from "@sovnation/engine/execution/air/AirliftExecution";
import { AirportExecution } from "@sovnation/engine/execution/air/AirportExecution";
import { BomberExecution } from "@sovnation/engine/execution/air/BomberExecution";
import { BombRunExecution } from "@sovnation/engine/execution/air/BombRunExecution";
import { CargoPlaneExecution } from "@sovnation/engine/execution/air/CargoPlaneExecution";
import { MoveWarshipExecution } from "@sovnation/engine/execution/MoveWarshipExecution";
import { AirAssaultExecution } from "@sovnation/engine/execution/strike/AirAssaultExecution";
import { TradeShipExecution } from "@sovnation/engine/execution/TradeShipExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import type { Execution, Player, Unit } from "@sovnation/engine/game/Game";
import { isCutOff, isGrounded } from "@sovnation/engine/game/influence/Embargo";
import { expectSnapshotRoundTrip } from "../util/Snapshot";
import { linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Embargo", nobody trades with a country, its fuel is cut. */

const { Human } = PlayerType;
const LONG = INFLUENCE_TICKS.embargo;

let w: World;
let author: Player;
let prey: Player;
let other: Player;

const gold = (p: Player) => Number(p.gold());
const at = (x: number, y: number) => w.game.ref(x, y);

describe("on land", () => {
  beforeEach(async () => {
    w = await world([
      ["author", Human, 40],
      ["prey", Human, 80],
      ["other", Human, 60],
    ]);
    [author, prey, other] = w.players;
  });

  function airport(p: Player, x: number, y: number): Unit {
    const unit = p.buildUnit(UnitType.Airport, at(x, y), {});
    w.game.addExecution(new AirportExecution(unit));
    return unit;
  }

  test("nobody trades with it for a minute and a half, then all is back", () => {
    expect(prey.canTrade(other)).toBe(true);
    const before = gold(author);
    const { price } = w.aim(author, "embargo", { on: prey });
    w.order(author, "embargo", { on: prey });
    expect(before - gold(author)).toBe(price);
    expect(isCutOff(w.game, prey)).toBe(true);
    expect(prey.canTrade(other)).toBe(false);
    expect(other.canTrade(prey)).toBe(false);
    expect(other.canTrade(author)).toBe(true);
    expect(linesOf(w, prey)).toContain("embargo_on_you");
    // Nobody declared anything.
    expect(other.hasEmbargoAgainst(prey)).toBe(false);
    expect(w.game.wars().atWar(author, prey)).toBe(false);
    w.run(LONG + 1);
    expect(prey.canTrade(other)).toBe(true);
    expect(linesOf(w, prey)).toContain("embargo_over");
    expect(w.news.map((n) => n.event)).toEqual(["began", "ended"]);
  });

  test("not twice in a row on the same country, and dearer each time", () => {
    const first = w.aim(author, "embargo", { on: prey }).price;
    w.order(author, "embargo", { on: prey });
    expect(w.aim(author, "embargo", { on: prey }).block).toBe("running");
    expect(w.aim(other, "embargo", { on: prey }).block).toBe("running");
    w.run(LONG + 1);
    const again = w.aim(author, "embargo", { on: prey });
    expect(again.block).toBe("sheltered");
    expect(again.until).toBeGreaterThan(w.game.ticks());
    // Somebody else's turn costs more to the same hand.
    const second = w.aim(author, "embargo", { on: other }).price;
    expect(second).toBeGreaterThan(first * 1.2);
    w.run(INFLUENCE_SAFE_TICKS.embargo);
    expect(w.aim(author, "embargo", { on: prey }).block).toBe(null);
  });

  test("a cargo plane already flying to it turns round, and pays nobody", () => {
    const from = airport(other, 170, 100);
    const to = airport(prey, 45, 100);
    w.game.addExecution(new CargoPlaneExecution(other, from, to));
    w.run(20);
    const [plane] = other.units(UnitType.CargoPlane);
    const flying = plane.tile();
    w.order(author, "embargo", { on: prey });
    const paid = [prey.tradeGold(), other.tradeGold()];
    w.run(10);
    expect(plane.isActive()).toBe(true);
    // Back towards its own airport, to the east.
    expect(w.game.x(plane.tile())).toBeGreaterThan(w.game.x(flying));
    w.run(60);
    expect(plane.isActive()).toBe(false);
    expect([prey.tradeGold(), other.tradeGold()]).toEqual(paid);
  });

  test("its bombers stay on the ground, unless an oil well works", () => {
    airport(prey, 60, 100);
    w.run(2);
    w.game.addExecution(new BomberExecution(prey, at(60, 100), true));
    w.run(2);
    const [bomber] = prey.units(UnitType.Bomber);
    const strike = () => {
      w.game.addExecution(new BombRunExecution(prey, at(20, 100)));
      w.run(8);
      return w.game.manhattanDist(bomber.tile(), at(60, 100)) > 3;
    };
    w.order(author, "embargo", { on: prey });
    expect(isGrounded(w.game, prey)).toBe(true);
    const well = prey.buildUnit(UnitType.OilWell, at(70, 100), {});
    w.run(12);
    expect(isGrounded(w.game, prey)).toBe(false);
    expect(linesOf(w, prey)).toContain("embargo_well_works");
    well.disable(100);
    w.run(12);
    expect(isGrounded(w.game, prey)).toBe(true);
    expect(linesOf(w, prey)).toContain("embargo_well_lost");
    expect(strike()).toBe(false);
    expect(linesOf(w, prey)).toContain("grounded_bombers");
    well.disable(0);
    w.run(12);
    expect(strike()).toBe(true);
  });

  test("its troop planes too, but those in the air land", () => {
    airport(prey, 60, 100);
    prey.addTroops(200_000);
    w.run(2);
    const fly = (exec: Execution) => {
      w.game.addExecution(exec);
      w.run(2);
      return prey.units(UnitType.TransportPlane).length;
    };
    const airlift = () => new AirliftExecution(prey, at(20, 100), 5000);
    const [there, away] = [w.game.owner(at(20, 100)), fly(airlift())];
    expect(away).toBe(1);
    w.order(author, "embargo", { on: prey });
    expect(isGrounded(w.game, prey)).toBe(true);
    // Refused, while the first plane flies on and drops its soldiers.
    expect(fly(airlift())).toBe(1);
    expect(linesOf(w, prey)).toContain("grounded_planes");
    expect(fly(new AirAssaultExecution(prey, at(20, 100), 5000))).toBe(1);
    w.run(60);
    expect(prey.units(UnitType.TransportPlane)).toHaveLength(0);
    expect(w.game.owner(at(20, 100))).toBe(prey);
    expect(there).not.toBe(prey);
  });

  test("a save in the middle of it goes on the same", async () => {
    w.order(author, "embargo", { on: prey });
    w.run(100);
    await expectSnapshotRoundTrip(w.game, "big_plains", LONG);
  });
});

describe("at sea", () => {
  let port: Unit;
  let theirs: Unit;

  beforeEach(async () => {
    w = await world(
      [
        ["prey", Human, 8],
        ["other", Human, 0],
        ["author", Human, 0],
      ],
      { map: "half_land_half_ocean" },
    );
    [prey, other, author] = w.players;
    for (const t of [...prey.tiles()]) {
      if (w.game.y(t) >= 8) other.conquer(t);
      if (w.game.y(t) >= 14) author.conquer(t);
    }
    port = prey.buildUnit(UnitType.Port, at(7, 1), {});
    theirs = other.buildUnit(UnitType.Port, at(7, 12), {});
  });

  test("a trade ship on its way turns round and sells nothing", () => {
    w.game.addExecution(new TradeShipExecution(prey, port, theirs));
    w.run(4);
    const [ship] = prey.units(UnitType.TradeShip);
    expect(ship.isActive()).toBe(true);
    w.order(author, "embargo", { on: prey });
    const before = [prey.tradeGold(), other.tradeGold()];
    w.run(40);
    expect(ship.isActive()).toBe(false);
    expect([prey.tradeGold(), other.tradeGold()]).toEqual(before);
  });

  test("a trade ship called back goes home the way it came", () => {
    w.game.addExecution(new TradeShipExecution(prey, port, theirs));
    w.run(2);
    const [ship] = prey.units(UnitType.TradeShip);
    const follow = (ticks: number) => {
      const tiles: number[] = [];
      for (let i = 0; i < ticks && ship.isActive(); i++) {
        if (ship.tile() !== tiles[tiles.length - 1]) tiles.push(ship.tile());
        w.run(1);
      }
      return tiles;
    };
    const out = follow(6);
    expect(out.length).toBeGreaterThan(4);
    w.order(author, "embargo", { on: prey });
    const back = follow(60);
    expect(ship.isActive()).toBe(false);
    expect(back.pop()).toBe(port.tile());
    expect(back.slice(-out.length)).toEqual(out.reverse());
  });

  test("its warships go back to port and stay there, then sail again", () => {
    const warship = prey.buildUnit(UnitType.Warship, at(14, 14), {
      patrolTile: at(14, 14),
    });
    w.game.addExecution(new WarshipExecution(warship));
    w.run(5);
    w.order(author, "embargo", { on: prey });
    w.run(60);
    const docked = w.game.euclideanDistSquared(warship.tile(), port.tile());
    expect(docked).toBeLessThan(16);
    // Submarines need no oil: their order says nothing of it.
    const sub = prey.buildUnit(UnitType.Submarine, at(14, 14), {
      patrolTile: at(14, 14),
    });
    w.game.addExecution(new MoveWarshipExecution(prey, [sub.id()], at(14, 10)));
    w.run(2);
    expect(linesOf(w, prey)).not.toContain("grounded_fleet");
    w.game.addExecution(
      new MoveWarshipExecution(prey, [warship.id()], at(14, 14)),
    );
    w.run(40);
    expect(w.game.euclideanDistSquared(warship.tile(), port.tile())).toBe(
      docked,
    );
    expect(linesOf(w, prey)).toContain("grounded_fleet");
    w.run(LONG);
    w.game.addExecution(
      new MoveWarshipExecution(prey, [warship.id()], at(14, 14)),
    );
    w.run(200);
    expect(
      w.game.euclideanDistSquared(warship.tile(), at(14, 14)),
    ).toBeLessThan(w.game.euclideanDistSquared(port.tile(), at(14, 14)) / 2);
  });
});
