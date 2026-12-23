import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { GameConfig } from "@sovnation/engine-api/Schemas";
import {
  BRIDGE_BUILD_TICKS,
  BRIDGE_HALF_WIDTH,
  BRIDGE_PRICE,
  BRIDGE_PRICE_MAX,
  BRIDGE_PRICE_STEP,
  BRIDGE_SPAN,
  bridgeLanes,
} from "@sovnation/engine-lib/game/BridgeRules";
import { EMP_OFF_TICKS } from "@sovnation/engine-lib/game/EmpRules";
import { STRIKE_KNOCKOUT_TICKS } from "@sovnation/engine-lib/game/StrikeRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import {
  bombImpact,
  missileImpact,
  noToll,
} from "@sovnation/engine/execution/strike/Strike";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { ArmyField, armyField } from "@sovnation/engine/game/ArmyField";
import { bridgeAim, bridges } from "@sovnation/engine/game/Bridges";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { answerPeace, offerPeace } from "@sovnation/engine/game/Peace";
import {
  restoreGame,
  snapshotGame,
} from "@sovnation/engine/snapshot/GameSnapshot";
import { rageAt } from "./util/Events";
import { riverGame, riverMaps } from "./util/RiverMap";
import { diffSnapshots } from "./util/Snapshot";
import { UseRealAttackLogic } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

/**
 * SovNation: military bridges. Two plains of 96 rows on both sides of a river
 * whose water starts at x = 100: `me` holds the west, `them` the east.
 */
const AT = 100;
const ROW = 48;
let game: Game;
let me: Player;
let them: Player;
let field: ArmyField;
let river: number;

/** The first column of the east bank. */
const east = () => AT + river;
const at = (x: number, y = ROW) => game.ref(x, y);

function rect(p: Player, x0: number, x1: number, y0 = 0, y1 = game.height()) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (game.isLand(at(x, y))) p.conquer(at(x, y));
    }
  }
}

async function start(water: number, config: Partial<GameConfig> = {}) {
  river = water;
  game = await riverGame(
    { river },
    [
      new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
      new PlayerInfo("them", PlayerType.Human, "them_client", "them_id"),
    ],
    { ConfigClass: UseRealAttackLogic, config },
  );
  me = game.player("me_id");
  them = game.player("them_id");
  rect(me, 0, AT);
  rect(them, east(), game.width());
  me.setSpawnTile(at(30));
  them.setSpawnTile(at(170));
  game.addExecution(
    new ArmyFieldExecution(),
    new PlayerExecution(me),
    new PlayerExecution(them),
  );
  me.setTroops(150_000);
  them.setTroops(100_000);
  me.addGold(2_000_000n);
  them.addGold(2_000_000n);
  executeTicks(game, 200);
  field = armyField(game)!;
}

/** Orders a bridge at a click, without waiting for it. */
function order(click: TileRef, by = me): Unit | undefined {
  game.addExecution(
    new ConstructionExecution(by, UnitType.MilitaryBridge, click),
  );
  executeTicks(game, 2);
  return by.units(UnitType.MilitaryBridge).slice(-1)[0];
}

function build(click = at(AT), by = me): Unit {
  const bridge = order(click, by);
  if (bridge === undefined) throw new Error("no bridge");
  executeTicks(game, BRIDGE_BUILD_TICKS + 3);
  expect(bridge.isUnderConstruction()).toBe(false);
  return bridge;
}

function attack(from: Player, to: Player, front: TileRef, troops = 300_000) {
  game.addExecution(
    new AttackExecution(troops, from, to.id(), null, true, front),
  );
}

const landOf = (p: Player, x0: number, x1: number) => {
  let n = 0;
  p.tiles().forEach((t) => {
    if (game.x(t) >= x0 && game.x(t) < x1) n++;
  });
  return n;
};
const landEast = (p: Player) => landOf(p, east(), game.width());
const isOpen = () => bridges(game).open().length > 0;

describe("where a bridge goes", () => {
  test("from my bank to the land across, wherever I click near it", async () => {
    await start(6);
    for (const click of [at(AT - 1), at(AT + 3), at(east() + 2), at(AT - 9)]) {
      expect(bridgeAim(game, me, click)).toEqual({
        near: at(AT - 1),
        far: at(east()),
        block: null,
      });
    }
    // The same water, the other way round.
    expect(bridgeAim(game, them, at(AT + 3))).toEqual({
      near: at(east()),
      far: at(AT - 1),
      block: null,
    });
    // Deep in the land, a click is not about a bridge.
    expect(bridgeAim(game, me, at(AT - 40)).block).toBe("no_bank");
  });

  test(`over ${BRIDGE_SPAN} tiles of water at most`, async () => {
    await start(BRIDGE_SPAN);
    expect(bridgeAim(game, me, at(AT)).block).toBe(null);
    await start(BRIDGE_SPAN + 1);
    expect(bridgeAim(game, me, at(AT)).block).toBe("too_wide");
    expect(me.canBuild(UnitType.MilitaryBridge, at(AT))).toBe(false);
  });

  test("not toward an ally, nor a country at peace", async () => {
    await start(6);
    me.createAllianceRequest(them)!.accept();
    expect(bridgeAim(game, me, at(AT)).block).toBe("ally");
    expect(me.canBuild(UnitType.MilitaryBridge, at(AT))).toBe(false);
    me.breakAlliance(me.allianceWith(them)!);
    expect(bridgeAim(game, me, at(AT)).block).toBe(null);
    game.wars().hostile(me, them, game.ticks());
    expect(offerPeace(game, me, them)).toBe(true);
    expect(answerPeace(game, me, them, true)).toBe(true);
    expect(bridgeAim(game, me, at(AT)).block).toBe("peace");
  });

  test("not on another building, but right beside it", async () => {
    await start(6);
    for (let y = 0; y < game.height(); y += 6) {
      me.buildUnit(UnitType.City, at(AT - 1, y), {});
    }
    expect(bridgeAim(game, me, at(AT)).block).toBe("crowded");
    me.units(UnitType.City)
      .filter((c) => game.y(c.tile()) === 54)
      .forEach((c) => c.delete());
    expect(bridgeAim(game, me, at(AT)).near).toBe(at(AT - 1, 54));
  });

  test("between two banks of mine only when the army can't walk over", async () => {
    await start(6);
    rect(me, east(), game.width());
    expect(bridgeAim(game, me, at(AT)).block).toBe("own");
    await start(11);
    rect(me, east(), game.width());
    expect(bridgeAim(game, me, at(AT)).block).toBe(null);
  });

  test("on another continent, it takes a carrier", async () => {
    await start(6);
    // Everything I hold is on one continent, and the other bank on another.
    vi.spyOn(me, "continents").mockReturnValue(0);
    expect(bridgeAim(game, me, at(AT)).block).toBe("carrier");
    me.buildUnit(UnitType.AircraftCarrier, at(AT + 2, 60), {
      patrolTile: at(AT + 2, 60),
    });
    expect(bridgeAim(game, me, at(AT)).block).toBe(null);
  });

  test("costs more with each one I hold", async () => {
    await start(6);
    const cost = () => game.unitInfo(UnitType.MilitaryBridge).cost(game, me);
    expect(cost()).toBe(BigInt(BRIDGE_PRICE));
    const gold = me.gold();
    build();
    expect(me.gold()).toBeLessThan(gold);
    expect(cost()).toBe(BigInt(BRIDGE_PRICE + BRIDGE_PRICE_STEP));
    for (const y of [10, 25, 70, 85]) build(at(AT, y));
    expect(cost()).toBe(BigInt(BRIDGE_PRICE_MAX));
  });
});

describe("the bridgehead", () => {
  test("joins what faces what beside the bridge", async () => {
    await start(6);
    const lanes = bridgeLanes(game.map(), at(AT - 1), at(east()));
    expect(lanes).toHaveLength(2 * BRIDGE_HALF_WIDTH + 1);
    for (const [near, far] of lanes) {
      expect(me.tiles().has(near)).toBe(true);
      expect(them.tiles().has(far)).toBe(true);
      expect(game.y(near)).toBe(game.y(far));
    }
  });

  test("the land touches while the bridge is open, not before", async () => {
    await start(6);
    const bridge = order(at(AT))!;
    executeTicks(game, 20);
    expect(bridge.isUnderConstruction()).toBe(true);
    expect(me.sharesBorderWith(them)).toBe(false);
    expect(me.canAttack(at(east()))).toBe(false);
    executeTicks(game, BRIDGE_BUILD_TICKS);
    expect(me.sharesBorderWith(them)).toBe(true);
    expect(them.sharesBorderWith(me)).toBe(true);
    expect(me.nearby()).toContain(them);
    expect(me.canAttack(at(east()))).toBe(true);
  });

  test("whoever is across is told, by name and place", async () => {
    await start(6);
    game.addExecution(
      new ConstructionExecution(me, UnitType.MilitaryBridge, at(AT)),
    );
    const said = [game.executeNextTick(), game.executeNextTick()]
      .flatMap((u) => u[GameUpdateType.DisplayEvent])
      .filter((m) => m.message === "events_display.bridge_toward_you");
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({
      playerID: them.smallID(),
      focusPlayerID: me.smallID(),
      focusTile: at(east()),
    });
  });
});

describe("an attack over a bridge", () => {
  test("takes land on the other side", async () => {
    await start(6);
    build();
    attack(me, them, at(east()));
    executeTicks(game, 100);
    expect(landEast(me)).toBeGreaterThan(80);
    expect(me.units(UnitType.TransportShip)).toHaveLength(0);
  });

  test("over the widest water too, both ways", async () => {
    // Two cells between the banks: the attackers wait out of reach of the
    // place they fight for.
    await start(BRIDGE_SPAN);
    build();
    expect(isOpen()).toBe(true);
    attack(me, them, at(east()));
    executeTicks(game, 100);
    expect(landEast(me)).toBeGreaterThan(40);

    await start(BRIDGE_SPAN);
    build();
    them.setTroops(900_000);
    attack(them, me, at(AT - 1), 700_000);
    executeTicks(game, 100);
    expect(landOf(them, 0, AT)).toBeGreaterThan(40);
  });

  test("goes the other way just as well", async () => {
    await start(6);
    build();
    them.setTroops(900_000);
    attack(them, me, at(AT - 1), 700_000);
    executeTicks(game, 100);
    expect(landOf(them, 0, AT)).toBeGreaterThan(80);
  });

  test("over free land too", async () => {
    await start(6);
    for (let y = 30; y < 70; y++) {
      for (let x = east(); x < east() + 30; x++) them.relinquish(at(x, y));
    }
    expect(me.canAttack(at(east() + 5))).toBe(false);
    build();
    expect(me.canAttack(at(east() + 5))).toBe(true);
    game.addExecution(
      new AttackExecution(20_000, me, null, null, true, at(east())),
    );
    executeTicks(game, 60);
    expect(landEast(me)).toBeGreaterThan(80);
  });

  test("stops at peace, and the bridge stays", async () => {
    await start(6);
    build();
    attack(me, them, at(east()));
    executeTicks(game, 30);
    expect(offerPeace(game, me, them)).toBe(true);
    expect(answerPeace(game, me, them, true)).toBe(true);
    executeTicks(game, 5);
    const land = landEast(me);
    attack(me, them, at(east()));
    executeTicks(game, 30);
    expect(landEast(me)).toBe(land);
    expect(isOpen()).toBe(true);
  });

  test("coastal batteries that bleed boats do nothing to it", async () => {
    await start(6);
    for (const y of [30, 48, 66]) {
      game.addExecution(
        new ConstructionExecution(
          them,
          UnitType.CoastalBattery,
          at(east() + 1, y),
        ),
      );
    }
    executeTicks(game, 200);
    for (let i = 0; i < 6; i++) {
      game.addExecution(new TransportShipExecution(me, at(east()), 20_000));
      executeTicks(game, 25);
    }
    const byBoat = landEast(me);
    build();
    me.setTroops(1_000_000);
    attack(me, them, at(east()), 900_000);
    executeTicks(game, 200);
    // 49 with no battery on that coast.
    expect(byBoat).toBeLessThan(35);
    expect(landEast(me)).toBeGreaterThan(60);
  });
});

describe("whose bridge it is", () => {
  test("taking its bank takes it, open", async () => {
    await start(6);
    const bridge = build();
    them.conquer(bridge.tile());
    executeTicks(game, 2);
    expect(bridge.isActive()).toBe(true);
    expect(bridge.owner()).toBe(them);
    expect(bridge.isUnderConstruction()).toBe(false);
    expect(isOpen()).toBe(true);
  });

  test("a bridge that joins my foothold keeps it from crumbling", async () => {
    await start(6);
    build();
    // Twenty-five tiles across, with nothing else to hold them.
    rect(me, east(), east() + 5, ROW - 2, ROW + 3);
    executeTicks(game, 300);
    expect(landEast(me)).toBe(25);
  });
});

describe("closing and breaking", () => {
  test("an EMP missile closes it, then it opens again", async () => {
    await start(6);
    const bridge = build();
    bridge.disable(EMP_OFF_TICKS);
    executeTicks(game, 2);
    expect(isOpen()).toBe(false);
    expect(me.sharesBorderWith(them)).toBe(false);
    attack(me, them, at(east()));
    executeTicks(game, 30);
    expect(landEast(me)).toBe(0);
    executeTicks(game, EMP_OFF_TICKS);
    expect(me.sharesBorderWith(them)).toBe(true);
  });

  test("troops already across fight on when it closes", async () => {
    await start(6);
    const bridge = build();
    attack(me, them, at(east()));
    executeTicks(game, 60);
    const land = landEast(me);
    expect(land).toBeGreaterThan(20);
    bridge.disable(EMP_OFF_TICKS);
    executeTicks(game, 40);
    expect(landEast(me)).toBeGreaterThan(land);
  });

  test("troops that have not crossed come home unharmed", async () => {
    await start(6);
    const bridge = build();
    bridge.disable(EMP_OFF_TICKS);
    executeTicks(game, 2);
    const before = me.troops();
    attack(me, them, at(east()));
    executeTicks(game, 10);
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(me.troops()).toBeGreaterThanOrEqual(before);
  });

  test("a missile closes it, a second one breaks it", async () => {
    await start(6);
    const bridge = build();
    missileImpact(game, them, bridge.tile(), bridge, noToll());
    executeTicks(game, 2);
    expect(bridge.isActive()).toBe(true);
    expect(isOpen()).toBe(false);
    missileImpact(game, them, bridge.tile(), bridge, noToll());
    expect(bridge.isActive()).toBe(false);
    executeTicks(game, STRIKE_KNOCKOUT_TICKS);
    expect(isOpen()).toBe(false);
  });

  test("a bomb breaks it", async () => {
    await start(6);
    const bridge = build();
    bombImpact(game, them, bridge.tile(), bridge, noToll());
    expect(bridge.isActive()).toBe(false);
    executeTicks(game, 1);
    expect(me.sharesBorderWith(them)).toBe(false);
  });

  test("it falls when the water takes one of its banks", async () => {
    await start(6, { waterNukes: true });
    const bridge = build();
    them.relinquish(at(east()));
    game.queueWaterConversion(at(east()));
    executeTicks(game, 5);
    expect(game.isWater(at(east()))).toBe(true);
    expect(bridge.isActive()).toBe(false);
    expect(isOpen()).toBe(false);
  });
});

describe("the army on a bridge", () => {
  /** Mass of `p` whose cell starts at column `x0` or later. */
  const massFrom = (p: Player, x0: number) => {
    const f = field.field(p);
    let s = 0;
    const add = (v: number, c: number) => {
      if (field.cellX(c) * 8 >= x0) s += v;
    };
    f.rest.forEach(add);
    for (const o of f.orders) o.carried.forEach(add);
    return s;
  };

  test("walks over the water between two banks of mine", async () => {
    await start(12);
    rect(me, east(), game.width());
    executeTicks(game, 5);
    const goTo = (x: number) =>
      field.distances(field.field(me), [field.cellOf(at(x))]);
    const home = field.cellOf(at(40));
    expect(goTo(180).has(home)).toBe(false);
    const bridge = build();
    expect(goTo(180).has(home)).toBe(true);
    game.addExecution(new ArmyExecution(me, at(180), 50_000));
    const before = massFrom(me, 160);
    executeTicks(game, 700);
    expect(me.units(UnitType.TransportShip)).toHaveLength(0);
    expect(massFrom(me, 160)).toBeGreaterThan(before + 20_000);
    bridge.delete();
    executeTicks(game, 2);
    expect(goTo(180).has(home)).toBe(false);
  });

  test("never leaves troops hanging over the water", async () => {
    await start(12);
    rect(me, east(), game.width());
    const bridge = build();
    game.addExecution(new ArmyExecution(me, at(180), 100_000));
    const deck = field.cellOf(at(AT + 6));
    const onDeck = () => {
      const f = field.field(me);
      let s = f.rest.get(deck) ?? 0;
      for (const o of f.orders) s += o.carried.get(deck) ?? 0;
      return s;
    };
    for (let i = 0; i < 600 && onDeck() < 500; i++) game.executeNextTick();
    expect(onDeck()).toBeGreaterThanOrEqual(500);
    const troops = me.troops();
    bridge.delete();
    executeTicks(game, 12);
    expect(onDeck()).toBe(0);
    expect(field.field(me).total()).toBeLessThanOrEqual(me.troops() + 1);
    expect(me.troops()).toBeGreaterThan(troops * 0.9);
  });

  test("gathers at a bridge as at any border", async () => {
    await start(6);
    build();
    executeTicks(game, 10);
    const cells = field.borderCells(me);
    expect(cells.enemy).toContain(field.cellOf(at(AT - 1)));
  });
});

describe("in a flood", () => {
  const flood = () => rageAt(game, WorldEventKind.Flood, at(AT), 80);
  const heard = (ticks: number) => {
    const said: string[] = [];
    for (let i = 0; i < ticks; i++) {
      for (const m of game.executeNextTick()[GameUpdateType.DisplayEvent]) {
        said.push(m.message);
      }
    }
    return said;
  };

  test("keeps a way dry on both banks, as far as the water goes", async () => {
    await start(6);
    flood();
    const wet = (x: number, y = ROW) => game.closedGround(at(x, y)) !== null;
    expect(wet(AT - 1)).toBe(true);
    expect(wet(east())).toBe(true);
    const bridge = build();
    // Out of the water on either side, without a break.
    for (let x = AT - 1; x > AT - 40; x--) expect(wet(x)).toBe(false);
    for (let x = east(); x < east() + 40; x++) expect(wet(x)).toBe(false);
    // The banks beside it are still under water.
    for (const y of [ROW - 12, ROW + 12]) {
      expect(wet(AT - 1, y)).toBe(true);
      expect(wet(east(), y)).toBe(true);
    }
    expect(game.isCauseway(at(east()))).toBe(true);
    bridge.disable(EMP_OFF_TICKS);
    executeTicks(game, 2);
    expect(wet(east())).toBe(true);
    expect(game.isCauseway(at(east()))).toBe(false);
  });

  test("soldiers stay on the way it keeps dry, as long as it stands", async () => {
    await start(6);
    flood();
    const stands = (x: number, p = me) => {
      const cell = field.cellOf(at(x));
      return field.perils.behind(field.field(p), cell) === cell;
    };
    executeTicks(game, 2);
    expect(stands(AT - 1)).toBe(false);
    const bridge = build();
    executeTicks(game, 2);
    expect(stands(AT - 1)).toBe(true);
    expect(stands(east(), them)).toBe(true);
    // A saved game says the same at once, before it looks at its bridges.
    const { perils } = field;
    const saved = perils.toState();
    perils.fromState(saved);
    expect(perils.toState()).toEqual(saved);
    expect(stands(AT - 1)).toBe(true);
    bridge.disable(EMP_OFF_TICKS);
    executeTicks(game, 2);
    expect(stands(AT - 1)).toBe(false);
  });

  test("an attack crosses by the bridge, and wins the land behind", async () => {
    await start(6);
    build();
    flood();
    me.setTroops(400_000);
    them.setTroops(40_000);
    attack(me, them, at(east()));
    expect(heard(200)).not.toContain("events_display.attack_closed_flood");
    expect(landEast(me)).toBeGreaterThan(60);
    // Never over the drowned bank beside the dry way.
    me.tiles().forEach((t) => {
      if (game.x(t) >= east()) expect(game.closedGround(t)).toBe(null);
    });
  });

  test("a fire on the far bank still stops it, before any war", async () => {
    await start(6);
    build();
    rageAt(game, WorldEventKind.ForestFire, at(east() + 20), 60);
    const troops = me.troops();
    const trade = me.canTrade(them);
    attack(me, them, at(east()), 60_000);
    expect(heard(3)).toContain("events_display.attack_closed_fire");
    expect(me.outgoingAttacks()).toHaveLength(0);
    expect(me.troops()).toBeGreaterThanOrEqual(troops);
    expect(me.canTrade(them)).toBe(trade);
    expect(game.wars().atWar(me, them)).toBe(false);
  });
});

describe("a saved game", () => {
  const save = async (check: () => void) => {
    const bytes = snapshotGame(game);
    const restored = restoreGame(bytes, {
      config: (gc) => new UseRealAttackLogic(gc, false),
      ...(await riverMaps({ river })),
    });
    expect(diffSnapshots(bytes, snapshotGame(restored))).toEqual([]);
    for (let i = 0; i < 60; i++) {
      game.executeNextTick();
      restored.executeNextTick();
      if (i % 10 === 9) {
        expect(
          diffSnapshots(snapshotGame(game), snapshotGame(restored)),
        ).toEqual([]);
      }
    }
    expect(
      restored.player("me_id").sharesBorderWith(restored.player("them_id")),
    ).toBe(me.sharesBorderWith(them));
    check();
  };

  test("goes on the same: being built, open, fought over", async () => {
    await start(6);
    order(at(AT));
    await save(() => expect(isOpen()).toBe(false));
    executeTicks(game, 60);
    expect(isOpen()).toBe(true);
    attack(me, them, at(east()));
    executeTicks(game, 20);
    await save(() => expect(landEast(me)).toBeGreaterThan(20));
  });

  test("closed by an EMP missile, and with an army on it", async () => {
    await start(12);
    rect(me, east(), game.width() - 20);
    const bridge = build();
    game.addExecution(new ArmyExecution(me, at(170), 100_000));
    executeTicks(game, 40);
    await save(() => expect(isOpen()).toBe(true));
    bridge.disable(30);
    executeTicks(game, 3);
    await save(() => expect(isOpen()).toBe(true));
  });
});
