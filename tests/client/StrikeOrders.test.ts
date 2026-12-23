import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GameMapType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { BuildableUnit } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  STRIKE_KNOCKOUT_TICKS,
  STRIKE_SHELTER_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { AircraftCarrierExecution } from "@sovnation/engine/execution/air/AircraftCarrierExecution";
import { BomberExecution } from "@sovnation/engine/execution/air/BomberExecution";
import { BombRunExecution } from "@sovnation/engine/execution/air/BombRunExecution";
import { MissileSiloExecution } from "@sovnation/engine/execution/MissileSiloExecution";
import { AirAssaultExecution } from "@sovnation/engine/execution/strike/AirAssaultExecution";
import { CoastalStrikeExecution } from "@sovnation/engine/execution/strike/CoastalStrikeExecution";
import { LandingExecution } from "@sovnation/engine/execution/strike/LandingExecution";
import { SaturationExecution } from "@sovnation/engine/execution/strike/SaturationExecution";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import type {
  Execution,
  Game,
  Player,
  Unit,
} from "@sovnation/engine/game/Game";
import type { PlayerImpl } from "@sovnation/engine/game/PlayerImpl";
import type { UnitImpl } from "@sovnation/engine/game/UnitImpl";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { EventBus } from "@sovnation/shared/EventBus";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  aimedTile,
  ClickOrder,
  OrderContext,
  placeOrder,
  readOrder,
} from "../../src/client/hud/MapOrders";
import {
  BoardOrder,
  orderStatus,
  salvoPrice,
  watchAssault,
} from "../../src/client/hud/Strikes";
import {
  MoveWarshipIntentEvent,
  SendStrikeIntentEvent,
} from "../../src/client/Transport";
import {
  armOrder,
  ENOUGH_BOMBS,
  StrikeKind,
  UIState,
} from "../../src/client/UIState";
import type { GameView, PlayerView } from "../../src/client/view";
import { rageAt } from "../util/Events";
import { setup } from "../util/Setup";
import { executeTicks } from "../util/utils";

/**
 * SovNation: the tag beside the pointer says what a click would do. These
 * tests read it on the real Earth map and give the same order to the real
 * engine: whatever the tag promises must start, and what it refuses must not.
 * `me` holds Tunisia's coast, `them` Sicily, across a strait.
 */
const WORLD = "../../../resources/maps/world4000";
const TUNIS: [number, number] = [2040, 648];
const SICILY: [number, number] = [2086, 614];

let game: Game;
let me: Player;
let them: Player;

/** The engine's own objects, with the few names the client's views add. */
const seen = new WeakMap<object, object>();
function asView<T extends object>(target: T, extra: object): T {
  let view = seen.get(target) as T | undefined;
  if (view === undefined) {
    view = new Proxy(target, {
      get(on, key) {
        if (key in extra) return extra[key as keyof typeof extra];
        const value = Reflect.get(on, key, on);
        return typeof value === "function" ? value.bind(on) : value;
      },
    });
    seen.set(target, view);
  }
  return view;
}
const unitView = (u: Unit): Unit =>
  asView(u, {
    owner: () => playerView(u.owner()),
    targetUnitId: () => u.targetUnit()?.id(),
    // As UnitView counts it.
    secondsOff: () =>
      u.isConverting() ? Math.ceil((u.conversionEnd() - game.ticks()) / 10) : 0,
  });
const playerView = (p: Player): Player =>
  asView(p, {
    units: (...types: UnitType[]) => p.units(types).map(unitView),
    landing: () => (p as PlayerImpl).landing,
    readyMissileCount: () =>
      p
        .units(UnitType.MissileSilo)
        .reduce((n, s) => n + s.level() - s.missileTimerQueue().length, 0),
    isFriendly: (o: Player) => p.isFriendly(o),
    peaceUntil: () => 0,
  });
const gameView = (): GameView =>
  asView(game, {
    owner: (t: TileRef) => {
      const owner = game.owner(t);
      return owner.isPlayer() ? playerView(owner as Player) : owner;
    },
    unit: (id: number) => {
      const u = game.unit(id);
      return u === undefined ? undefined : unitView(u);
    },
    units: (...types: UnitType[]) =>
      types.flatMap((type) => game.units(type)).map(unitView),
    myPlayer: () => playerView(me),
    elapsedGameSeconds: () => 3600,
    worldEvents: { all: () => worldEvents(game) },
  }) as unknown as GameView;

const BOMB = {
  type: UnitType.AtomBomb,
  cost: 750_000n,
} as unknown as BuildableUnit;

function context(ui: Partial<UIState> = {}): OrderContext {
  return {
    game: gameView(),
    me: playerView(me) as unknown as PlayerView,
    ui: { attackRatio: 0.3, bombPrice: BOMB, ...ui } as UIState,
    eventBus: new EventBus(),
  };
}

function land(p: Player, x: number, y: number, r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t)) p.conquer(t);
    }
  }
}

function near(x: number, y: number, ok: (t: TileRef) => boolean): TileRef {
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

function ship(type: UnitType.Submarine | UnitType.AircraftCarrier) {
  const t = near(2068, 622, (t) => game.isOcean(t));
  const u = me.buildUnit(type, t, { patrolTile: t });
  if (type === UnitType.Submarine) u.setTargetable(false);
  game.addExecution(
    type === UnitType.Submarine
      ? new SubmarineExecution(u)
      : new AircraftCarrierExecution(u),
  );
  return u;
}

beforeEach(async () => {
  game = await setup(
    WORLD,
    { gameMap: GameMapType.World4000, instantBuild: true },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
      new PlayerInfo("ally", PlayerType.Human, null, "ally_id"),
    ],
  );
  me = game.player("me_id");
  them = game.player("them_id");
  land(me, ...TUNIS, 20);
  land(them, ...SICILY, 16);
  me.addTroops(2_000_000);
  them.addTroops(500_000);
  me.addGold(50_000_000n);
  executeTicks(game, 2);
});

/** Everything the five attacks need. */
function arm() {
  ship(UnitType.Submarine);
  ship(UnitType.AircraftCarrier);
  const mine = (t: TileRef) => game.owner(t) === me;
  const airport = me.buildUnit(UnitType.Airport, near(...TUNIS, mine), {});
  const silo = me.buildUnit(UnitType.MissileSilo, near(2044, 652, mine), {});
  silo.increaseLevel();
  silo.increaseLevel();
  game.addExecution(new MissileSiloExecution(silo));
  executeTicks(game, 2);
  game.addExecution(new BomberExecution(me, airport.tile()));
  // The silo's new levels load.
  executeTicks(game, 320);
}

const ORDER: Record<StrikeKind, (t: TileRef) => Execution> = {
  salvo: (t) => new CoastalStrikeExecution(me, t),
  bombers: (t) => new BombRunExecution(me, t),
  saturation: (t) => new SaturationExecution(me, t, 2),
  landing: (t) => new LandingExecution(me, t, 300_000),
  assault: (t) => new AirAssaultExecution(me, t, 60_000),
};

/** Spots of every sort: enemy coast and inland, mine, nobody's, sea, far. */
const SPOTS: [string, number, number][] = [
  ["the enemy's coast", 2078, 616],
  ["the enemy's middle", 2086, 612],
  ["my own land", 2040, 648],
  ["free land", 2060, 540],
  ["open sea", 2010, 590],
  ["land out of reach", 2600, 500],
];

/** Gives the order to the engine; whether something came of it. */
function starts(kind: StrikeKind, tile: TileRef): boolean {
  const exec = ORDER[kind](tile);
  exec.init(game, game.ticks());
  switch (kind) {
    // Over once ordered: the bombers have a spot to go to, the bombs fly.
    case "bombers":
      return me.units(UnitType.Bomber)[0].targetTile() !== undefined;
    case "saturation":
      executeTicks(game, 3);
      return me.units(UnitType.AtomBomb).length > 0;
    default:
      return exec.isActive();
  }
}

describe("the tag and the engine agree", () => {
  for (const kind of Object.keys(ORDER) as StrikeKind[]) {
    test(kind, () => {
      arm();
      const ctx = context();
      expect(orderStatus(ctx.game, ctx.me, kind, BOMB).state).toBe("ready");
      const spots = SPOTS.map(([what, x, y]) => {
        const at = game.ref(x, y);
        const refused = readOrder(ctx, kind, at).refusal !== null;
        return { what, tile: aimedTile(ctx, kind, at), refused };
      });
      const good = spots.filter((s) => !s.refused);
      expect(good.map((s) => s.what)).toContain("the enemy's coast");
      for (const { what, tile } of spots.filter((s) => s.refused)) {
        // The engine would let me bomb free land or my own: the board won't.
        if (kind === "saturation") continue;
        expect(starts(kind, tile), `${kind} on ${what}`).toBe(false);
      }
      expect(starts(kind, good[0].tile), `${kind} on ${good[0].what}`).toBe(
        true,
      );
    });
  }
});

describe("the tag knows what keeps planes on the ground", () => {
  const PLANES = ["bombers", "assault"] as const;
  const read = (kind: ClickOrder, x = 2078, y = 616) =>
    readOrder(context(), kind, game.ref(x, y)).refusal;

  test.each(PLANES)("bad weather over the target or the base: %s", (kind) => {
    arm();
    expect(read(kind)).toBeNull();
    const events = worldEvents(game);
    rageAt(game, WorldEventKind.Volcano, game.ref(2078, 616), 6, 300);
    expect(read(kind)).toEqual({
      key: "sky_shut_there",
      params: { seconds: 30 },
    });
    expect(starts(kind, game.ref(2078, 616))).toBe(false);
    events.pop();
    // Over the airport and the carrier alike.
    rageAt(game, WorldEventKind.Volcano, game.ref(2050, 640), 40, 300);
    expect(read(kind, 2092, 612)?.key).toBe("sky_shut_base");
    expect(starts(kind, game.ref(2092, 612))).toBe(false);
  });

  test("an embargo without an oil well, for all but submarines", () => {
    arm();
    const view = context();
    const embargo = { progress: 1000, until: game.ticks() + 420 };
    Object.assign(me, { influenceOf: () => embargo });
    const status = (order: BoardOrder) =>
      orderStatus(view.game, view.me, order, BOMB);
    for (const order of [...PLANES, "airlift", "landing"] as const) {
      expect(status(order), order).toMatchObject({
        state: "wait",
        note: { key: "no_fuel", params: { seconds: 42 } },
      });
    }
    expect(status("salvo").state).toBe("ready");
    // Ships take the order, and sail when there is oil: said beside it.
    const sail = (kind: "carriers" | "submarines") => {
      const read = readOrder(
        context({ fleetOrder: { kind, percent: 100 } }),
        "fleet",
        near(2068, 622, (t) => game.isOcean(t)),
      );
      return read.refusal === null ? (read.warning?.key ?? null) : "refused";
    };
    expect(sail("carriers")).toBe("fleet_no_fuel");
    expect(sail("submarines")).toBeNull();
    embargo.progress = 0;
    expect(status("bombers").state).toBe("ready");
    expect(sail("carriers")).toBeNull();
  });
});

describe("the tag warns of a strike that hits no building", () => {
  const spot = () => near(2078, 616, (t) => game.owner(t) === them);
  const warning = (kind: "salvo" | "bombers") => {
    const ctx = context();
    const read = readOrder(ctx, kind, spot());
    if (read.refusal !== null) throw new Error(read.refusal.key);
    return read.warning ?? null;
  };

  test.each(["salvo", "bombers"] as const)("%s", (kind) => {
    arm();
    expect(warning(kind)).toEqual({ key: "no_building" });
    const city = them.buildUnit(UnitType.City, spot(), {});
    expect(warning(kind)).toBeNull();
    city.knockOut(STRIKE_KNOCKOUT_TICKS);
    // Out of service, it can still lose a level.
    expect(warning(kind)).toBeNull();
    executeTicks(game, STRIKE_KNOCKOUT_TICKS + 200);
    expect(warning(kind)).toEqual({
      key: "sheltered",
      params: { seconds: (STRIKE_SHELTER_TICKS - 200) / 10 },
    });
    // The screen knows it too.
    expect((city as UnitImpl).toUpdate().conversion?.end).toBe(
      city.conversionEnd(),
    );
    executeTicks(game, STRIKE_SHELTER_TICKS);
    expect(warning(kind)).toBeNull();
  });
});

describe("a landing far inland", () => {
  test("is refused by the tag, as the engine refuses it", () => {
    arm();
    // The middle of the Sahara, further than boats look for a beach.
    land(them, 2020, 800, 3);
    const inland = game.ref(2020, 800);
    expect(game.owner(inland)).toBe(them);
    expect(readOrder(context(), "landing", inland).refusal?.key).toBe(
      "landing_inland",
    );
    expect(starts("landing", inland)).toBe(false);
  });
});

test("a saturation warns of my own land in the blast, and spares an ally", () => {
  arm();
  const spot = near(2078, 616, (t) => game.owner(t) === them);
  const read = () => readOrder(context(), "saturation", spot);
  expect(read()).toMatchObject({ refusal: null, warning: null });

  vi.spyOn(game.config(), "nukeMagnitudes").mockReturnValue({
    inner: 60,
    outer: 60,
  });
  expect(read()).toMatchObject({
    refusal: null,
    warning: { key: "own_land" },
  });

  const ally = game.player("ally_id");
  land(ally, 2004, 644, 4);
  ally.buildUnit(UnitType.City, spot, {});
  expect(read().refusal).toBeNull();
  me.createAllianceRequest(ally)!.accept();
  executeTicks(game, 1);
  expect(read().refusal?.key).toBe("ally_in_blast");
});

test("an airborne assault under way: no second one until it has dropped", () => {
  arm();
  const screen = gameView();
  const mine = playerView(me) as unknown as PlayerView;
  const view = (updates: object[]) =>
    Object.assign(Object.create(screen), {
      updatesSinceLastTick: () => ({ [GameUpdateType.DisplayEvent]: updates }),
    }) as GameView;
  const away = (playerID: number) => [
    {
      message: "events_display.assault_away",
      playerID,
      params: { name: "Italy", seconds: 6 },
    },
  ];
  const theirs = view(away(them.smallID()));
  watchAssault(theirs, mine);
  expect(orderStatus(theirs, mine, "assault").state).toBe("ready");
  const ours = view(away(me.smallID()));
  watchAssault(ours, mine);
  expect(orderStatus(ours, mine, "assault")).toMatchObject({
    state: "wait",
    note: { key: "under_way" },
  });
  // A plane for my own soldiers can still go.
  expect(orderStatus(ours, mine, "airlift").state).toBe("ready");
  executeTicks(game, 61);
  expect(orderStatus(ours, mine, "assault").state).toBe("ready");
});

describe("a saturation and the launchers over the spot", () => {
  const spot = () => near(2078, 616, (t) => game.owner(t) === them);
  const read = (bombs = ENOUGH_BOMBS) => {
    const strikeOptions = { salvo: false, bombers: false, bombs };
    const aim = readOrder(context({ strikeOptions }), "saturation", spot());
    if (aim.refusal !== null) throw new Error(aim.refusal.key);
    return {
      sent: aim.title.params?.count,
      stopped: aim.detail?.params?.stopped,
      through: aim.detail?.params?.through,
      warning: aim.warning ?? null,
    };
  };
  const launcher = (owner: Player, levels: number) => {
    const sam = owner.buildUnit(UnitType.SAMLauncher, spot(), {});
    for (let i = 1; i < levels; i++) sam.increaseLevel();
    return sam;
  };

  test("none there: the fewest are enough, and all land", () => {
    arm();
    expect(read()).toEqual({ sent: 2, stopped: 0, through: 2, warning: null });
  });

  test("it sends one more than they can shoot down", () => {
    arm();
    launcher(them, 2);
    expect(read()).toEqual({ sent: 3, stopped: 2, through: 1, warning: null });
    // Fewer, asked for by hand, are all lost.
    expect(read(2)).toMatchObject({
      through: 0,
      warning: { key: "saturation_short", params: { need: 3 } },
    });
  });

  test("anyone's launcher counts, but not a friend's, nor one that is off", () => {
    arm();
    launcher(them, 1);
    const ally = launcher(game.player("ally_id"), 1);
    expect(read()).toMatchObject({ stopped: 2 });
    ally.knockOut(100);
    expect(read()).toMatchObject({ stopped: 1 });
  });

  test("a launcher that only reaches the way there counts too", () => {
    arm();
    const silo = me.units(UnitType.MissileSilo)[0].tile();
    const t = near(game.x(silo) - 5, game.y(silo), (t) => game.isLand(t));
    const range = game.config().samRange(1);
    expect(game.euclideanDistSquared(t, silo)).toBeLessThan(range ** 2);
    expect(game.euclideanDistSquared(t, spot())).toBeGreaterThan(range ** 2);
    them.buildUnit(UnitType.SAMLauncher, t, {});
    expect(read()).toMatchObject({ stopped: 1 });
  });

  test("too many of them for any saturation: it says so", () => {
    arm();
    launcher(them, 8);
    expect(read()).toMatchObject({
      sent: 3,
      through: 0,
      warning: { key: "saturation_hopeless", params: { stopped: 8 } },
    });
  });

  test("the order sends what the tag said", () => {
    arm();
    launcher(them, 2);
    const ctx = context();
    const sent: number[] = [];
    ctx.eventBus.on(SendStrikeIntentEvent, ({ intent }) => {
      if (intent.type === "saturation") sent.push(intent.amount);
    });
    placeOrder(ctx, "saturation", spot());
    expect(sent).toEqual([3]);
  });
});

describe("a click", () => {
  test("just off a coast means that coast, for a landing and a salvo only", () => {
    const ctx = context();
    const shore = near(
      2070,
      614,
      (t) => game.owner(t) === them && game.isOceanShore(t),
    );
    const sea = near(
      game.x(shore) - 6,
      game.y(shore),
      (t) => game.isOcean(t) && game.euclideanDistSquared(t, shore) > 9,
    );
    for (const order of ["landing", "salvo"] as const) {
      const aimed = aimedTile(ctx, order, sea);
      expect(game.owner(aimed) === them).toBe(true);
      expect(game.isOceanShore(aimed)).toBe(true);
    }
    expect(aimedTile(ctx, "bombers", sea)).toBe(sea);
    expect(aimedTile(ctx, "fleet", sea)).toBe(sea);
    const open = game.ref(2010, 590);
    expect(aimedTile(ctx, "landing", open)).toBe(open);
  });

  test("sends the order once, with its help, then puts it down", () => {
    arm();
    const ctx = context({
      strikeOptions: { salvo: true, bombers: false, bombs: 2 },
    });
    armOrder(ctx.ui, "landing");
    const sent: SendStrikeIntentEvent[] = [];
    ctx.eventBus.on(SendStrikeIntentEvent, (e) => sent.push(e));
    placeOrder(ctx, "landing", game.ref(2078, 616));
    expect(sent).toHaveLength(1);
    expect(sent[0].intent).toMatchObject({
      type: "landing",
      salvo: true,
      troops: Math.floor(me.troops() * 0.3),
    });
    expect(ctx.ui.strikeArmed ?? null).toBeNull();
  });

  test("that can do nothing keeps the order armed", () => {
    arm();
    const ctx = context();
    armOrder(ctx.ui, "bombers");
    const sent: unknown[] = [];
    ctx.eventBus.on(SendStrikeIntentEvent, (e) => sent.push(e));
    placeOrder(ctx, "bombers", game.ref(...TUNIS));
    expect(sent).toHaveLength(0);
    expect(ctx.ui.strikeArmed).toBe("bombers");
  });

  test("at sea moves the picked share of the fleet, the closest first", () => {
    const subs = [0, 1, 2, 3].map(() => ship(UnitType.Submarine));
    const ctx = context({ fleetOrder: { kind: "submarines", percent: 50 } });
    const moved: MoveWarshipIntentEvent[] = [];
    ctx.eventBus.on(MoveWarshipIntentEvent, (e) => moved.push(e));
    placeOrder(ctx, "fleet", game.ref(2010, 590));
    expect(moved).toHaveLength(1);
    expect(moved[0].unitIds).toHaveLength(2);
    expect(subs.map((s) => s.id())).toEqual(
      expect.arrayContaining(moved[0].unitIds),
    );
  });
});

describe("what an order needs", () => {
  const status = (order: BoardOrder) => {
    const ctx = context();
    return orderStatus(ctx.game, ctx.me, order, BOMB);
  };

  test("nothing owned: each says what to buy first", () => {
    const buys = (
      ["salvo", "bombers", "saturation", "landing", "assault", "fleet"] as const
    ).map((order) => {
      const s = status(order);
      expect(s.state, order).toBe("locked");
      return s.buy;
    });
    // Ships wait for a port, planes for an airport.
    expect(buys).toEqual([
      UnitType.Port,
      UnitType.Airport,
      UnitType.MissileSilo,
      UnitType.Port,
      UnitType.Airport,
      UnitType.Port,
    ]);
    expect(status("defend").state).toBe("ready");
  });

  test("a salvo waits for its reload, then for its gold", () => {
    const sub = ship(UnitType.Submarine);
    expect(status("salvo").state).toBe("ready");
    sub.launch();
    const waiting = status("salvo");
    expect(waiting.state).toBe("wait");
    expect(waiting.note.key).toBe("reload");
    executeTicks(game, 620);
    expect(status("salvo").state).toBe("ready");
    me.removeGold(me.gold());
    expect(status("salvo").state).toBe("poor");
  });

  test("a saturation waits for its second missile, not for the first", () => {
    const at = near(...TUNIS, (t) => game.owner(t) === me);
    const silo = me.buildUnit(UnitType.MissileSilo, at, {});
    silo.increaseLevel();
    game.addExecution(new MissileSiloExecution(silo));
    const cooldown = game.config().SiloCooldown();
    executeTicks(game, cooldown + 10);
    const seconds = () => status("saturation").note.params?.seconds;

    // One missile fired, the other still loaded.
    silo.launch();
    executeTicks(game, 100);
    expect(status("saturation").state).toBe("wait");
    expect(seconds()).toBe(Math.ceil((cooldown - 100) / 10));
    // Both fired, one after the other: the last one decides.
    silo.launch();
    expect(seconds()).toBe(Math.ceil(cooldown / 10));
    executeTicks(game, cooldown - 50);
    expect(seconds()).toBe(5);
    executeTicks(game, 51);
    expect(status("saturation").state).toBe("ready");
  });

  test("what I own but is stopped is waited for, not bought again", () => {
    arm();
    const [airport] = me.units(UnitType.Airport);
    const [silo] = me.units(UnitType.MissileSilo);
    airport.knockOut(300);
    silo.knockOut(300);
    me.units(UnitType.AircraftCarrier)[0].delete(true, them);
    const off = (unit: string) => ({
      state: "wait",
      note: { key: "off", params: { unit: `unit_type.${unit}`, seconds: 30 } },
    });
    expect(status("assault")).toMatchObject(off("airport"));
    expect(status("airlift")).toMatchObject(off("airport"));
    expect(status("saturation")).toMatchObject(off("missile_silo"));
    // The bomber is on the ground there, not in flight.
    expect(status("bombers")).toMatchObject(off("airport"));
    expect(status("assault").buy).toBeUndefined();
  });

  test("bombers on their way back are flying: they rearm once down", () => {
    arm();
    const [bomber] = me.units(UnitType.Bomber);
    const base = bomber.tile();
    const flying = { state: "wait", note: { key: "flying" } };
    bomber.launch();
    bomber.move(game.ref(2060, 625));
    expect(status("bombers")).toMatchObject(flying);
    bomber.move(base);
    expect(status("bombers")).toMatchObject({
      state: "wait",
      note: { key: "reload", params: { seconds: 45 } },
    });
  });

  test("a building going up is waited for too", () => {
    const at = near(...TUNIS, (t) => game.owner(t) === me);
    me.buildUnit(UnitType.Airport, at, {}).setUnderConstruction(true);
    expect(status("airlift")).toMatchObject({
      state: "wait",
      note: { key: "building", params: { unit: "unit_type.airport" } },
    });
  });

  test("a salvo is free with endless gold, as the engine has it", () => {
    ship(UnitType.Submarine);
    const { game: view, me: mine } = context();
    expect(salvoPrice(view, mine)).toBe(200_000n);
    game.config().gameConfig().infiniteGold = true;
    me.removeGold(me.gold());
    expect(status("salvo")).toMatchObject({ state: "ready", price: 0n });
    const read = readOrder(context(), "salvo", game.ref(2078, 616));
    expect(read).toMatchObject({ refusal: null, title: { key: "salvo" } });
  });

  test("a carrier under repair opens no landing", () => {
    const carrier = ship(UnitType.AircraftCarrier);
    expect(status("landing").state).toBe("ready");
    carrier.updateWarshipState({ state: "retreating" });
    expect(status("landing").state).toBe("wait");
    expect(status("landing").note.key).toBe("repair");
  });
});

// Kept in step with ClickOrder: a new order needs a reading.
const _orders: Record<ClickOrder, true> = {
  airlift: true,
  assault: true,
  bombers: true,
  defend: true,
  fleet: true,
  landing: true,
  salvo: true,
  saturation: true,
  // Influence: read by hud/Influence.ts (tests/client/InfluenceOrders.test.ts).
  bounty: true,
  cyberattack: true,
  embargo: true,
  guerrilla: true,
  mercenaries: true,
  mobilization: true,
};
void _orders;
