import {
  Difficulty,
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { BomberExecution } from "@sovnation/engine/execution/air/BomberExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import {
  FLEET_PLANS,
  navalGoals,
  wants,
} from "@sovnation/engine/execution/nation/NationNavalGoals";
import { NationSavings } from "@sovnation/engine/execution/nation/NationSavings";
import * as NationStance from "@sovnation/engine/execution/nation/NationStance";
import {
  NationStrikeBehavior,
  STRIKE_TUNING,
} from "@sovnation/engine/execution/nation/NationStrikeBehavior";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { portBlockader } from "@sovnation/engine/execution/PortBlockade";
import { RetreatExecution } from "@sovnation/engine/execution/RetreatExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { underCoastalGuns } from "@sovnation/engine/game/CoastalToll";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { setup } from "./util/Setup";
import { declareWar, executeTicks } from "./util/utils";

/**
 * SovNation: nations buy and use bombers, submarines, carriers, airlifts and
 * blockades at every difficulty. On the real Earth map: `nation` holds
 * Tunisia's coast, `them` Sicily and the toe of Italy.
 */
const WORLD = "../../../resources/maps/world4000";
const ALL = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];
let game: Game;
let nation: Player;
let them: Player;

function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

function spiral(x: number, y: number, ok: (t: number) => boolean) {
  for (let r = 0; r < 60; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const t = game.ref(x + dx, y + dy);
        if (ok(t)) return t;
      }
    }
  }
  throw new Error("nothing there");
}
const landOf = (p: Player, x: number, y: number, shore = false) =>
  spiral(x, y, (t) => game.owner(t) === p && (!shore || game.isOceanShore(t)));
const waterNear = (x: number, y: number) =>
  spiral(x, y, (t) => game.isOcean(t));

function ship(type: UnitType, x: number, y: number): Unit {
  const t = waterNear(x, y);
  const unit = nation.buildUnit(type as UnitType.Warship, t, { patrolTile: t });
  if (type === UnitType.Submarine) {
    unit.setTargetable(false);
    game.addExecution(new SubmarineExecution(unit));
  } else if (type === UnitType.AircraftCarrier) {
    game.addExecution(new AircraftCarrierExecution(unit));
  } else {
    game.addExecution(new WarshipExecution(unit));
  }
  return unit;
}

async function start(difficulty: Difficulty) {
  game = await setup(
    WORLD,
    { gameMap: GameMapType.World4000, instantBuild: true, difficulty },
    [
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
      new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
    ],
  );
  nation = game.player("nation_id");
  them = game.player("them_id");
  land(nation, 2040, 648, 20);
  land(them, 2086, 614, 16);
  nation.addTroops(3_000_000);
  them.addTroops(300_000);
  nation.addGold(100_000_000n);
  executeTicks(game, 2);
}

/** Acts until `done`, or gives up. */
function play(done: () => boolean, times = 400): boolean {
  const behavior = new NationStrikeBehavior(
    new PseudoRandom(11),
    game,
    nation,
    null,
    () => true,
  );
  for (let i = 0; i < times; i++) {
    behavior.act();
    executeTicks(game, 3);
    if (done()) return true;
  }
  return false;
}

/** Only thinks of a landing, until one is under way; or gives up. */
function playLanding(times = 150): boolean {
  const difficulty = game.config().gameConfig().difficulty;
  const behavior = new NationStrikeBehavior(
    new PseudoRandom(11),
    game,
    nation,
    null,
    () => true,
  );
  for (let i = 0; i < times && nation.landing === null; i++) {
    behavior["land"](STRIKE_TUNING[difficulty]);
    executeTicks(game, 5);
  }
  return nation.landing !== null;
}

/** A war between them, so that bombs and missiles have someone to go to. */
function war() {
  land(nation, 2078, 616, 3);
  game.addExecution(new AttackExecution(20_000, them, nation.id()));
  executeTicks(game, 2);
  return () => {
    if (!nation.incomingAttacks().some((a) => a.attacker() === them)) {
      game.addExecution(new AttackExecution(20_000, them, nation.id()));
    }
  };
}

describe.each(ALL)("nations on %s", (difficulty) => {
  beforeEach(() => start(difficulty));

  test("buy bombers, and carriers and submarines unless Easy keeps them for its powers", () => {
    nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
    nation.buildUnit(UnitType.Airport, landOf(nation, 2030, 650), {});
    executeTicks(game, 1);
    expect(play(() => nation.units(UnitType.Bomber).length > 0)).toBe(true);
    if (difficulty === Difficulty.Easy) return;
    expect(play(() => nation.units(UnitType.AircraftCarrier).length > 0)).toBe(
      true,
    );
    expect(play(() => nation.units(UnitType.Submarine).length > 0)).toBe(true);
  });

  test("bomb an enemy at war with them", () => {
    nation.buildUnit(UnitType.Airport, landOf(nation, 2040, 648), {});
    game.addExecution(new BomberExecution(nation, landOf(nation, 2040, 648)));
    const city = them.buildUnit(UnitType.City, landOf(them, 2090, 612), {});
    // They may lose their foothold: a carrier keeps the way open.
    ship(UnitType.AircraftCarrier, 2060, 636);
    executeTicks(game, 2);
    const keepFighting = war();
    const hit = play(() => {
      keepFighting();
      return city.isUnderConstruction() || !city.isActive();
    });
    expect(hit).toBe(true);
  });

  test("bomb from the base that has an enemy in reach", () => {
    // The oldest bomber stands in the south of Africa, 500 tiles from the war.
    land(nation, 2230, 1100, 6);
    for (const [x, y] of [
      [2230, 1100],
      [2040, 648],
    ]) {
      const base = landOf(nation, x, y);
      nation.buildUnit(UnitType.Airport, base, {});
      game.addExecution(new BomberExecution(nation, base));
      executeTicks(game, 2);
    }
    them.buildUnit(UnitType.City, landOf(them, 2090, 612), {});
    ship(UnitType.AircraftCarrier, 2060, 636);
    const keepFighting = war();
    const flown = play(() => {
      keepFighting();
      return nation
        .units(UnitType.Bomber)
        .some((b) => b.targetTile() !== undefined);
    });
    expect(flown).toBe(true);
  });

  test("fire their submarines' missiles at its coast", () => {
    ship(UnitType.Submarine, 2075, 632);
    them.buildUnit(UnitType.City, landOf(them, 2086, 614), {});
    executeTicks(game, 2);
    const keepFighting = war();
    const fired = play(() => {
      keepFighting();
      return nation.units(UnitType.CruiseMissile).length > 0;
    });
    expect(fired).toBe(true);
  });

  test("send their submarines to a war whose fighting has paused", () => {
    const sub = ship(UnitType.Submarine, 2210, 670);
    them.buildUnit(UnitType.City, landOf(them, 2086, 614), {});
    executeTicks(game, 2);
    war();
    for (const a of them.outgoingAttacks()) {
      game.addExecution(new RetreatExecution(them, a.id()));
    }
    for (let i = 0; i < 300 && nation.incomingAttacks().length > 0; i++) {
      executeTicks(game, 1);
    }
    expect(nation.incomingAttacks()).toEqual([]);
    expect(
      game.euclideanDistSquared(sub.tile(), landOf(them, 2086, 614)),
    ).toBeGreaterThan(120 * 120);
    expect(play(() => nation.units(UnitType.CruiseMissile).length > 0)).toBe(
      true,
    );
  });

  test("leave their submarines on an enemy carrier till it is sunk", () => {
    // Easy leaves carriers alone.
    if (game.config().gameConfig().difficulty === Difficulty.Easy) return;
    nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
    const subs = [0, 1].map((i) => ship(UnitType.Submarine, 1960, 610 + i));
    them.buildUnit(UnitType.City, landOf(them, 2086, 614), {});
    // No execution: it stays put and launches no fighters.
    const at = waterNear(1850, 580);
    const carrier = them.buildUnit(UnitType.AircraftCarrier, at, {
      patrolTile: at,
    });
    executeTicks(game, 2);
    const keepFighting = war();
    // They live on elsewhere, whatever lands on them.
    land(them, 3000, 350, 6);
    declareWar(game, them, nation);
    const random = new PseudoRandom(11);
    const fleet = new NationWarshipBehavior(
      random,
      game,
      nation,
      new NationEmojiBehavior(random, game, nation),
    );
    const sunk = play(() => {
      keepFighting();
      // As NationExecution does: the carrier first, the strikes next.
      fleet.answerCarriers();
      return !carrier.isActive();
    }, 300);
    expect(sunk).toBe(true);
    expect(subs.some((s) => s.isActive())).toBe(true);
  });

  test("land across the sea under their carrier", () => {
    ship(UnitType.AircraftCarrier, 2060, 636);
    expect(play(() => nation.landing !== null)).toBe(true);
    const before = them.numTilesOwned();
    executeTicks(game, 700);
    expect(them.numTilesOwned()).toBeLessThan(before);
  });

  test("wait for their carrier to sink the ship that would sink their boats", () => {
    const carrier = ship(UnitType.AircraftCarrier, 2060, 636);
    const t = waterNear(2075, 632);
    const guard = them.buildUnit(UnitType.Warship, t, { patrolTile: t });
    game.addExecution(new WarshipExecution(guard));
    executeTicks(game, 2);
    expect(playLanding()).toBe(true);
    expect(guard.isActive()).toBe(false);
    expect(carrier.isActive()).toBe(true);
    const before = them.numTilesOwned();
    executeTicks(game, 700);
    expect(them.numTilesOwned()).toBeLessThan(before);
  });

  test("drop troops behind a weaker enemy", () => {
    nation.buildUnit(UnitType.Airport, landOf(nation, 2040, 648), {});
    them.buildUnit(UnitType.City, landOf(them, 2090, 612), {});
    executeTicks(game, 2);
    expect(play(() => nation.units(UnitType.TransportPlane).length > 0)).toBe(
      true,
    );
  });

  test("send more planes at once the better they play", () => {
    for (const x of [2024, 2032, 2040, 2048]) {
      nation.buildUnit(UnitType.Airport, landOf(nation, x, 648), {});
    }
    them.buildUnit(UnitType.City, landOf(them, 2090, 612), {});
    executeTicks(game, 2);
    const behavior = new NationStrikeBehavior(
      new PseudoRandom(11),
      game,
      nation,
      null,
      () => true,
    );
    // Only one assault runs at a time: the others are refused.
    for (let i = 0; i < 40; i++) behavior["airlift"](STRIKE_TUNING[difficulty]);
    const planes = new Set<Unit>();
    for (let tick = 0; tick < 300; tick++) {
      executeTicks(game, 1);
      nation.units(UnitType.TransportPlane).forEach((p) => planes.add(p));
    }
    expect(planes.size).toBe([2, 2, 3, 4][ALL.indexOf(difficulty)]);
  });

  test("close a port of an enemy at war with them", () => {
    const port = them.buildUnit(
      UnitType.Port,
      landOf(them, 2086, 614, true),
      {},
    );
    for (const dx of [0, 6, 12, 18]) ship(UnitType.Warship, 1990 + dx, 600);
    executeTicks(game, 2);
    const keepFighting = war();
    const closed = play(() => {
      keepFighting();
      return portBlockader(game, port) === nation;
    });
    expect(closed).toBe(true);
  });

  test("close a guarded port from beyond the range of its battery", () => {
    const quay = landOf(them, 2086, 614, true);
    const port = them.buildUnit(UnitType.Port, quay, {});
    const guns = spiral(
      game.x(quay) + 2,
      game.y(quay),
      (t) => game.owner(t) === them && game.isOceanShore(t) && t !== quay,
    );
    them.buildUnit(UnitType.CoastalBattery, guns, {});
    const fleet = [0, 6, 12, 18].map((dx) =>
      ship(UnitType.Warship, 1990 + dx, 600),
    );
    executeTicks(game, 2);
    expect(underCoastalGuns(game, nation, quay, 1)).toBe(true);
    const keepFighting = war();
    const closed = play(() => {
      keepFighting();
      return portBlockader(game, port) === nation;
    });
    expect(closed).toBe(true);
    const stations = fleet.map((w) => w.warshipState().patrolTile!);
    expect(stations.some((t) => underCoastalGuns(game, nation, t))).toBe(false);
  });
});

test("a salvo leaves the ship ordered on the same tick its gold", async () => {
  await start(Difficulty.Impossible);
  nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
  ship(UnitType.Submarine, 2075, 632);
  them.buildUnit(UnitType.City, landOf(them, 2086, 614), {});
  executeTicks(game, 2);
  war();
  // Its gold is just what the carrier it saved up for costs.
  const savings = new NationSavings(new PseudoRandom(3), game, nation);
  const cost = game.unitInfo(UnitType.AircraftCarrier).cost(game, nation);
  savings["goalType"] = UnitType.AircraftCarrier;
  savings["fund"] = cost;
  nation.removeGold(nation.gold());
  nation.addGold(cost + 50_000n);
  const behavior = new NationStrikeBehavior(
    new PseudoRandom(11),
    game,
    nation,
    savings,
    () => true,
  );
  behavior.act();
  executeTicks(game, 6);
  expect(nation.unitsOwned(UnitType.AircraftCarrier)).toBe(1);
});

test("nations send no landing boats across half the world", async () => {
  await start(Difficulty.Medium);
  land(nation, 2086, 614, 16);
  // They are left with the coast of America, and our carrier is off it.
  const t = spiral(1160, 610, (t) => game.isLand(t) && game.isOceanShore(t));
  land(them, game.x(t), game.y(t), 16);
  expect(them.numTilesOwned()).toBeGreaterThan(100);
  ship(UnitType.AircraftCarrier, game.x(t) + 20, game.y(t));
  expect(playLanding(20)).toBe(false);
});

test("a carrier goes ahead of the landing it opens the way for", async () => {
  await start(Difficulty.Medium);
  const carrier = ship(UnitType.AircraftCarrier, 1800, 590);
  const far = () =>
    game.euclideanDistSquared(carrier.tile(), landOf(them, 2086, 614));
  const before = far();
  expect(playLanding()).toBe(true);
  // Close enough for its planes to cover the beach before a boat leaves.
  expect(before).toBeGreaterThan(200 * 200);
  expect(far()).toBeLessThan(160 * 160);
});

test("nations only save up for what and pay for soon", async () => {
  await start(Difficulty.Medium);
  // No port, no airport: nothing to put a ship or a plane in.
  expect(navalGoals(game, nation)).toEqual([]);
  nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
  expect(navalGoals(game, nation).map((g) => g.type)).toEqual([
    UnitType.AircraftCarrier,
    UnitType.Submarine,
  ]);
  ship(UnitType.AircraftCarrier, 2060, 636);
  const goals = () => navalGoals(game, nation);
  expect(goals().map((g) => g.type)).toEqual([
    UnitType.Submarine,
    UnitType.Bomber,
  ]);
  // One bomber stands: a second one is less pressing than a first submarine.
  const bomber = () => goals().find((g) => g.type === UnitType.Bomber)!.weight;
  const before = bomber();
  nation.buildUnit(UnitType.Bomber, landOf(nation, 2040, 648), {
    targetUnit: nation.units(UnitType.AircraftCarrier)[0],
  });
  expect(bomber()).toBeLessThan(before * 0.6);
});

test.each([
  [Difficulty.Easy, false],
  [Difficulty.Medium, true],
  [Difficulty.Hard, true],
  [Difficulty.Impossible, true],
])(
  "on %s an enemy carrier in their waters makes a second submarine pressing: %s",
  async (difficulty, pressing) => {
    await start(difficulty);
    nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
    ship(UnitType.Submarine, 2060, 636);
    const weight = () =>
      navalGoals(game, nation).find((g) => g.type === UnitType.Submarine)
        ?.weight ?? 0;
    const before = weight();
    const at = waterNear(2120, 640);
    const carrier = them.buildUnit(UnitType.AircraftCarrier, at, {
      patrolTile: at,
    });
    // No concern of theirs, without a war.
    executeTicks(game, 1);
    expect(weight()).toBe(before);
    declareWar(game, them, nation);
    if (pressing) expect(weight()).toBeGreaterThan(Math.max(before * 1.9, 0.5));
    else expect(weight()).toBe(before);
    // Two are enough to sink it.
    ship(UnitType.Submarine, 2060, 640);
    const withTwo = weight();
    carrier.delete(false);
    executeTicks(game, 1);
    expect(weight()).toBe(withTwo);
  },
);

test("a person's carriers don't count in what the nations may own between them", async () => {
  await start(Difficulty.Medium);
  nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
  const person = game.addPlayer(
    new PlayerInfo("person", PlayerType.Human, null, "person_id"),
  );
  const carriers = (owner: Player) => {
    for (let i = 0; i < FLEET_PLANS[Difficulty.Medium].worldCarriers; i++) {
      const t = waterNear(2060 + i, 636);
      owner.buildUnit(UnitType.AircraftCarrier, t, { patrolTile: t });
    }
  };
  carriers(person);
  expect(wants(game, nation, UnitType.AircraftCarrier)).toBe(true);
  carriers(them);
  expect(wants(game, nation, UnitType.AircraftCarrier)).toBe(false);
});

test("a nation worn out by its wars still lands now and then", async () => {
  await start(Difficulty.Medium);
  ship(UnitType.AircraftCarrier, 2060, 636);
  const stance = {
    tired: () => true,
    noteWar: () => {},
    grudge: () => 0,
    fear: () => 0,
  };
  vi.spyOn(NationStance, "nationStance").mockReturnValue(stance as never);
  const landed = play(() => nation.landing !== null);
  vi.restoreAllMocks();
  expect(landed).toBe(true);
});

test("on Easy, only the biggest nations save up for carriers and submarines", async () => {
  await start(Difficulty.Easy);
  nation.buildUnit(UnitType.Port, landOf(nation, 2040, 648, true), {});
  const ships = [UnitType.AircraftCarrier, UnitType.Submarine];
  expect(navalGoals(game, nation).map((g) => g.type)).toEqual(ships);
  const bigger = {
    type: () => PlayerType.Nation,
    numTilesOwned: () => nation.numTilesOwned() + 1,
  } as Player;
  const players = vi.spyOn(game, "players");
  players.mockReturnValue([nation, ...new Array<Player>(4).fill(bigger)]);
  expect(navalGoals(game, nation).map((g) => g.type)).toEqual(ships);
  players.mockReturnValue([nation, ...new Array<Player>(5).fill(bigger)]);
  expect(navalGoals(game, nation)).toEqual([]);
});

test.each([
  [Difficulty.Easy, 1],
  [Difficulty.Medium, 2],
  [Difficulty.Hard, 4],
  [Difficulty.Impossible, 6],
])(
  "on %s a person is struck by %i nations at once at most",
  async (difficulty, most) => {
    const nations = Array.from(
      { length: 7 },
      (_, i) => new PlayerInfo(`n${i}`, PlayerType.Nation, null, `n${i}_id`),
    );
    game = await setup(
      WORLD,
      { gameMap: GameMapType.World4000, instantBuild: true, difficulty },
      [
        new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
        new PlayerInfo("them", PlayerType.Human, null, "them_id"),
        ...nations,
      ],
    );
    nation = game.player("nation_id");
    them = game.player("them_id");
    land(nation, 2040, 648, 20);
    land(them, 2086, 614, 16);
    const goal = landOf(them, 2086, 614);
    const behavior = new NationStrikeBehavior(
      new PseudoRandom(11),
      game,
      nation,
      null,
      () => true,
    );
    nation.addTroops(3_000_000);
    const isPrey = () =>
      behavior["isPrey"](STRIKE_TUNING[difficulty], them) as boolean;
    let strikers = 0;
    for (const { id } of nations) {
      expect(isPrey()).toBe(strikers < most);
      const p = game.player(id);
      p.conquer(landOf(nation, 2040, 648));
      // On its way from anywhere, as long as it aims at them.
      p.buildUnit(UnitType.CruiseMissile, landOf(nation, 2040, 648), {
        targetTile: goal,
      });
      strikers++;
    }
    // Between nations there is no such limit.
    expect(behavior["struckEnough"](STRIKE_TUNING[difficulty], nation)).toBe(
      false,
    );
  },
);
