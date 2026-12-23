import type {
  FleetAsk,
  FleetMissionStatus,
} from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GameMapType,
  type PlayerActions,
  type PlayerBuildableUnitType,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceOrder } from "@sovnation/engine-api/game/Influences";
import { BRIDGE_BUILD_TICKS } from "@sovnation/engine-lib/game/BridgeRules";
import { PASSAGES, passageTiles } from "@sovnation/engine-lib/game/Passages";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { FleetOrderExecution } from "@sovnation/engine/execution/fleet/FleetOrderExecution";
import { forecastFleet } from "@sovnation/engine/execution/fleet/Forecast";
import { peaceInfo } from "@sovnation/engine/execution/nation/NationPeace";
import { PeaceOfferExecution } from "@sovnation/engine/execution/peace/PeaceOfferExecution";
import { PeaceReplyExecution } from "@sovnation/engine/execution/peace/PeaceReplyExecution";
import type { Attack, Game, Player, Unit } from "@sovnation/engine/game/Game";
import { aimInfluence } from "@sovnation/engine/game/influence/Influence";
import type { PlayerImpl } from "@sovnation/engine/game/PlayerImpl";
import { worldEvents } from "@sovnation/engine/game/WorldEventState";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { bankMeant, deckAt } from "../../src/client/hud/BridgeAt";
import { PlayerActionHandler } from "../../src/client/hud/layers/PlayerActionHandler";
import { buildWheel } from "../../src/client/hud/layers/RadialMenuElements";
import type {
  WheelItem,
  WheelModel,
  WheelParams,
} from "../../src/client/hud/layers/WheelItems";
import { askAhead } from "../../src/client/hud/layers/WheelSea";
import {
  newSpot,
  readSpot,
  type WheelSpot,
} from "../../src/client/hud/layers/WheelSpot";
import { aimedTile } from "../../src/client/hud/MapOrders";
import { buildRefusal } from "../../src/client/hud/Refusal";
import {
  AttackRatioEvent,
  SpreadArmyEvent,
} from "../../src/client/InputHandler";
import { GoToPositionEvent } from "../../src/client/TransformHandler";
import {
  BuildUnitIntentEvent,
  CancelAttackIntentEvent,
  CancelBoatIntentEvent,
  SendAllianceExtensionIntentEvent,
  SendAllianceRequestIntentEvent,
  SendArmyIntentEvent,
  SendAttackIntentEvent,
  SendBoatAttackIntentEvent,
  SendBreakAllianceIntentEvent,
  SendDeleteUnitIntentEvent,
  SendDonateTroopsIntentEvent,
  SendEmbargoIntentEvent,
  SendFleetIntentEvent,
  SendInfluenceIntentEvent,
  SendPeaceOfferIntentEvent,
  SendPeaceReplyIntentEvent,
  SendSpawnIntentEvent,
  SendUpgradeStructureIntentEvent,
} from "../../src/client/Transport";
import type { UIState } from "../../src/client/UIState";
import type { GameView, PlayerView, UnitView } from "../../src/client/view";
import { rageAt } from "../util/Events";
import { setup } from "../util/Setup";
import { declareWar, executeTicks } from "../util/utils";

/**
 * SovNation: what a right click offers, read on the real Earth map from the
 * real engine. `me` holds Tunisia's coast; `foe`, a nation, the land west of
 * it; `them`, a person, Sicily, across a strait.
 */
const WORLD = "../../../resources/maps/world4000";
const TUNIS: [number, number] = [2040, 648];
const ALGERIA: [number, number] = [2004, 644];
const SICILY: [number, number] = [2086, 614];
const BRAZIL: [number, number] = [1515, 1140];
const SEA: [number, number] = [2068, 622];

let game: Game;
let me: Player;
let foe: Player;
let them: Player;
let sent: object[];
let elapsed: number;
let spawning: boolean;
/** The troops on each side of any border. */
let front: { mine: number; theirs: number };
const panel = { show: vi.fn(), openSendGoldModal: vi.fn(), openChat: vi.fn() };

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
    markedForDeletion: () => false,
    targetable: () => u.isTargetable(),
    transportShipState: () => ({
      isRetreating: u.transportShipState().isRetreating,
    }),
  });
const attackView = (a: Attack) => ({
  id: a.id(),
  attackerID: a.attacker().smallID(),
  targetID: a.target().isPlayer() ? (a.target() as Player).smallID() : 0,
  troops: a.troops(),
  retreating: a.retreating(),
});
const back = new WeakMap<object, Player>();
function playerView(p: Player): Player {
  const view = asView(p, {
    units: (...types: UnitType[]) => p.units(types).map(unitView),
    landing: () => (p as PlayerImpl).landing,
    readyMissileCount: () => 0,
    cosmetics: {},
    territoryColor: () => ({ toHex: () => "#123456" }),
    deleteUnitCooldown: () => 0,
    peaceUntil: (o: Player) => game.wars().peaceUntil(p, back.get(o) ?? o),
    isFriendly: (o: Player) => p.isFriendly(back.get(o) ?? o),
    isAlliedWith: (o: Player) => p.isAlliedWith(back.get(o) ?? o),
    isOnSameTeam: (o: Player) => p.isOnSameTeam(back.get(o) ?? o),
    isAtWarWith: (o: Player) => game.wars().atWar(p, back.get(o) ?? o),
    // What the engine tells their screen of them.
    fleetMissions: () =>
      (p as unknown as { fleet: FleetMissionStatus[] | null }).fleet ?? [],
    isMercenary: () => false,
    influence: () => null,
    bounty: () => 0,
    hasEmbargo: (o: Player) => p.hasEmbargoAgainst(o) || o.hasEmbargoAgainst(p),
    incomingAttacks: () => p.incomingAttacks().map(attackView),
    outgoingAttacks: () => p.outgoingAttacks().map(attackView),
    attackClusteredPositions: async () => [],
    borderTiles: async () => ({ borderTiles: new Set(p.borderTiles()) }),
    buildables: async (tile: TileRef, types: PlayerBuildableUnitType[]) =>
      p.buildableUnits(tile, types),
    profile: async () => p.playerProfile(),
  });
  back.set(view, p);
  return view;
}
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
    worldEvents: { all: () => worldEvents(game) },
    elapsedGameSeconds: () => elapsed,
    inSpawnPhase: () => spawning,
    playerBySmallID: (id: number) => {
      const player = game.playerBySmallID(id);
      return player.isPlayer() ? playerView(player as Player) : player;
    },
    worker: {
      influenceAims: async (id: string, orders: InfluenceOrder[]) =>
        orders.map((order) => aimInfluence(game, game.player(id), order)),
      armyFront: async () => front,
      fleetForecasts: async (id: string, asks: FleetAsk[]) =>
        asks.map((ask) => forecastFleet(game, game.player(id), ask)),
    },
  }) as unknown as GameView;

/** GameRunner.playerActions: what the engine tells the client of a spot. */
function actions(tile: TileRef): PlayerActions {
  const owner = game.owner(tile);
  const other = owner.isPlayer() ? (owner as Player) : null;
  return {
    canAttack: me.canAttack(tile),
    buildableUnits: me.buildableUnits(tile),
    canSendEmojiAllPlayers: false,
    ...(other === null || other === me
      ? {}
      : {
          interaction: {
            canSendAllianceRequest: me.canSendAllianceRequest(other),
            canBreakAlliance: me.isAlliedWith(other),
            canDonateGold: me.canDonateGold(other),
            canDonateTroops: me.canDonateTroops(other),
            donationWait: me.donationWait(other),
            allianceInfo: me.allianceInfo(other) ?? undefined,
            peace: peaceInfo(game, me, other),
          },
        }),
  } as PlayerActions;
}

const wheel = (...click: Parameters<typeof paramsAt>): WheelModel =>
  buildWheel(paramsAt(...click));

function paramsAt(
  tile: TileRef,
  change?: (a: PlayerActions) => void,
  reach = 5,
  spot?: WheelSpot,
): WheelParams {
  const bus = new EventBus();
  bus.emit = (event: object) => void sent.push(event);
  const uiState = { attackRatio: 0.3 } as UIState;
  const owner = game.owner(tile);
  const playerActions = actions(tile);
  change?.(playerActions);
  return {
    myPlayer: playerView(me) as unknown as PlayerView,
    selected: owner.isPlayer()
      ? (playerView(owner as Player) as unknown as PlayerView)
      : null,
    tile,
    playerActions,
    game: gameView(),
    playerActionHandler: new PlayerActionHandler(bus, uiState),
    playerPanel: panel as any,
    eventBus: bus,
    uiState,
    reach,
    spot,
  };
}

/** The wheel once what is around the click was found out. */
async function fullWheel(tile: TileRef): Promise<WheelModel> {
  const spot = newSpot();
  const mine = playerView(me) as unknown as PlayerView;
  await readSpot(spot, gameView(), mine, tile, 5);
  return wheel(tile, undefined, 5, spot);
}

/** The lines beside the wheel, without their prefix. */
const lines = (w: WheelModel) => (w.now ?? []).map((i) => i.id.slice(4));
const said = (w: WheelModel, id: string): WheelItem =>
  w.now!.find((i) => i.id === `now_${id}`)!;
const ids = (w: { items: WheelItem[] } | WheelItem[]) =>
  (Array.isArray(w) ? w : w.items).map((i) => i.id);
const pick = (w: WheelModel | WheelItem[], id: string): WheelItem => {
  const items = Array.isArray(w) ? w : [w.centre, ...w.items];
  return items.find((i) => i.id === id)!;
};

function land(p: Player, [x, y]: [number, number], r: number) {
  for (let dx = -r; dx <= r; dx++) {
    for (let dy = -r; dy <= r; dy++) {
      const t = game.ref(x + dx, y + dy);
      if (game.isLand(t) && !game.isImpassable(t) && !game.hasOwner(t)) {
        p.conquer(t);
      }
    }
  }
}

function near(
  [x, y]: [number, number],
  ok: (t: TileRef) => boolean,
  r = 60,
): TileRef {
  for (let d = 0; d < r; d++) {
    for (let dx = -d; dx <= d; dx++) {
      for (let dy = -d; dy <= d; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const t = game.ref(x + dx, y + dy);
        if (ok(t)) return t;
      }
    }
  }
  throw new Error("nothing there");
}
const of = (p: Player, at: [number, number]) =>
  near(at, (t) => game.owner(t) === p);
const free = (at: [number, number]) =>
  near(at, (t) => game.isLand(t) && !game.hasOwner(t) && !game.isImpassable(t));

const strike = (from: Player, to: Player) =>
  game.wars().hostile(from, to, game.ticks());
const war = (from: Player, to: Player) => {
  game.addExecution(new AttackExecution(2_000, from, to.id()));
  executeTicks(game, 3);
};

beforeEach(async () => {
  game = await setup(
    WORLD,
    {
      gameMap: GameMapType.World4000,
      instantBuild: true,
      donateTroops: true,
      donateGold: true,
    },
    [
      new PlayerInfo("me", PlayerType.Human, null, "me_id"),
      new PlayerInfo("Spain", PlayerType.Nation, null, "foe_id"),
      new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    ],
  );
  me = game.player("me_id");
  foe = game.player("foe_id");
  them = game.player("them_id");
  land(me, TUNIS, 18);
  land(foe, ALGERIA, 18);
  land(them, SICILY, 16);
  me.addTroops(200_000);
  foe.addTroops(200_000);
  them.addTroops(100_000);
  me.addGold(3_000_000n);
  executeTicks(game, 2);
  sent = [];
  elapsed = 3600;
  spawning = false;
  front = { mine: 1_000, theirs: 5_000 };
  vi.clearAllMocks();
});

describe("on a country", () => {
  test("only what can be done to it, each order aimed at the click", () => {
    const tile = of(foe, ALGERIA);
    const w = wheel(tile);
    expect(w.head.tone).toBe("info");
    expect(w.centre.id).toBe("attack");
    expect(ids(w)).toEqual([
      "peace",
      "bomb",
      "boat",
      "air",
      "protect",
      "influence",
      "info",
    ]);

    w.centre.run!();
    expect(sent[0]).toEqual(
      new SendAttackIntentEvent("foe_id", 0.3 * me.troops(), tile),
    );
    pick(w, "info").run!();
    expect(panel.show).toHaveBeenCalledWith(expect.anything(), tile);
  });

  test("influence: a ring of what can be done to it, told by the engine", async () => {
    const tile = of(foe, ALGERIA);
    const influence = pick(wheel(tile), "influence");
    influence.ring!();
    await vi.waitFor(() =>
      expect(pick(influence.ring!(), "influence_embargo").note).toBeDefined(),
    );
    const ring = influence.ring!();
    // It lost no land there: no guerrilla to raise.
    expect(ids(ring)).toEqual([
      "influence_bounty",
      "influence_mercenaries",
      "influence_embargo",
      "influence_cyberattack",
    ]);
    // Nothing to switch off there, and it says so.
    expect(pick(ring, "influence_cyberattack").off).toBe(
      "refusal.inf_nothing_to_stop",
    );
    pick(ring, "influence_embargo").run!();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(
      new SendInfluenceIntentEvent({
        type: "influence",
        kind: "embargo",
        target: "foe_id",
        tile: null,
        gold: 0,
      }),
    );
  });

  test("peace needs a war, says what they think, then offers it", () => {
    const tile = of(foe, ALGERIA);
    expect(pick(wheel(tile), "peace").off).toBeDefined();

    war(me, foe);
    // Its mind (NationPeace.weighPeace) has its own tests.
    const w = wheel(tile, (a) => {
      a.interaction!.peace!.lean = "open";
      a.interaction!.peace!.reason = "tired";
    });
    expect(w.head.tone).toBe("war");
    const peace = pick(w, "peace");
    expect(peace.off).toBeUndefined();
    expect(peace.note).toBe("radial_menu.lean_open");
    expect(peace.detail).toBe("radial_menu.answer_open");
    peace.run!();
    expect(sent[0]).toBeInstanceOf(SendPeaceOfferIntentEvent);
    expect((sent[0] as SendPeaceOfferIntentEvent).recipient.id()).toBe(
      "foe_id",
    );
  });

  test("a person's answer can't be guessed; an offer waits, a no has a delay", () => {
    strike(me, them);
    const tile = of(them, SICILY);
    const fresh = pick(wheel(tile), "peace");
    expect(fresh.off).toBeUndefined();
    expect(fresh.note).toBeUndefined();

    game.addExecution(new PeaceOfferExecution(me, "them_id"));
    executeTicks(game, 2);
    const waiting = pick(wheel(tile), "peace");
    expect(waiting.off).toBeDefined();
    expect(waiting.locked).toBeUndefined();
    expect(waiting.note).toBeDefined();

    game.addExecution(new PeaceReplyExecution("me_id", them, false));
    executeTicks(game, 2);
    const refused = pick(wheel(tile), "peace");
    expect(refused.off).toBeDefined();
    expect(refused.off).not.toBe(waiting.off);
  });

  test("their offer comes first to the eye, and one click accepts it", () => {
    strike(me, them);
    game.addExecution(new PeaceOfferExecution(them, "me_id"));
    executeTicks(game, 2);
    const peace = pick(wheel(of(them, SICILY)), "peace");
    expect(peace.urgent).toBe(true);
    peace.run!();
    const reply = sent[0] as SendPeaceReplyIntentEvent;
    expect(reply).toBeInstanceOf(SendPeaceReplyIntentEvent);
    expect([reply.requestor.id(), reply.accept]).toEqual(["them_id", true]);
  });

  test("at peace: the time left in the middle, and no order against it", () => {
    strike(me, them);
    game.addExecution(new PeaceOfferExecution(them, "me_id"));
    executeTicks(game, 2);
    game.addExecution(new PeaceReplyExecution("them_id", me, true));
    executeTicks(game, 2);
    const w = wheel(of(them, SICILY));
    expect(w.head.tone).toBe("peace");
    expect(w.centre.id).toBe("at_peace");
    expect(w.centre.off).toBeDefined();
    expect(w.centre.left).toBeGreaterThan(0.95);
    // An alliance can follow, between people only.
    expect(ids(w)).toEqual(["ally", "protect", "influence", "info"]);
    pick(w, "ally").run!();
    expect(sent[0]).toBeInstanceOf(SendAllianceRequestIntentEvent);
  });

  test("a person not at war is offered an alliance instead of a peace", () => {
    const w = wheel(of(them, SICILY));
    expect(ids(w)[0]).toBe("ally");
    expect(ids(w)).not.toContain("peace");
    // No way by land, but boats cross the strait: they are the middle, then.
    expect(w.centre.id).toBe("boat");
    expect(w.centre.off).toBeUndefined();
    expect(ids(w)).not.toContain("boat");
  });

  test("across an ocean, boats take a carrier", () => {
    land(them, BRAZIL, 9);
    const w = wheel(of(them, BRAZIL));
    expect(pick(w, "boat").off).toBe("refusal.needs_carrier_none");
  });

  test("boats land where the coast can be reached", () => {
    const shore = near(
      ALGERIA,
      (t) => game.owner(t) === foe && game.isOceanShore(t),
    );
    const boat = pick(wheel(shore), "boat");
    expect(boat.off).toBeUndefined();
    boat.run!();
    expect(sent[0]).toEqual(
      new SendBoatAttackIntentEvent(shore, 0.3 * me.troops()),
    );
  });

  test("a boat too many: they are all at sea, whatever the coast", () => {
    const shore = near(
      ALGERIA,
      (t) => game.owner(t) === foe && game.isOceanShore(t),
    );
    for (let i = 0; i < game.config().boatMaxNumber(); i++) {
      me.buildUnit(
        UnitType.TransportShip,
        near(SEA, (t) => game.isOcean(t)),
        {
          troops: 10,
        },
      );
    }
    expect(pick(wheel(shore), "boat").off).toBe(
      "events_display.no_boats_available",
    );
  });

  test("the opening truce holds every weapon, and says so", () => {
    elapsed = 0;
    vi.spyOn(game.config(), "spawnImmunityDuration").mockReturnValue(3000);
    const w = wheel(of(foe, ALGERIA), (a) => {
      a.canAttack = false;
      a.buildableUnits = a.buildableUnits.map((u) => ({
        ...u,
        canBuild: false,
      }));
    });
    for (const id of ["attack", "bomb", "boat"]) {
      expect(pick(w, id).off, id).toBeDefined();
    }
    expect(pick(w, "bomb").ring).toBeUndefined();
  });

  test("bombs and strikes stand in one ring, each with its price or its lock", () => {
    const w = wheel(of(foe, ALGERIA));
    const ring = pick(w, "bomb").ring!();
    expect(ids(ring)).toEqual([
      "build_EMP Missile",
      "build_Atom Bomb",
      "build_Hydrogen Bomb",
      "build_MIRV",
      "salvo",
      "bombers",
      "saturation",
    ]);
    // No silo, no submarine, no bomber yet.
    for (const i of ring) expect(i.off, i.id).toBeDefined();
    expect(ring.filter((i) => i.locked).length).toBeGreaterThan(3);
    expect(pick(ring, "build_Atom Bomb").note).toBeDefined();
  });

  test("a bomb near my land says so; near an ally's, it waits for the build bar", () => {
    me.addGold(100_000_000n);
    me.buildUnit(UnitType.MissileSilo, of(me, TUNIS), {});
    executeTicks(game, 2);
    const close = near(
      TUNIS,
      (t) =>
        game.owner(t) === foe &&
        game.neighbors(t).some((n) => game.owner(n) === me),
    );
    const bomb = (tile: TileRef) =>
      pick(pick(wheel(tile), "bomb").ring!(), "build_Atom Bomb");
    expect(bomb(close).off).toBeUndefined();
    expect(bomb(close).detail).toBe("refusal.bomb_hits_you");
    bomb(close).run!();
    expect(sent[0]).toMatchObject({ tile: close, allowBetrayal: false });

    them.buildUnit(UnitType.City, close, {});
    expect(bomb(close).off).toBeUndefined();
    me.createAllianceRequest(them)!.accept();
    executeTicks(game, 1);
    expect(bomb(close).off).toBe("refusal.ally_in_blast");
  });

  test("the EMP missile comes first, and names the building it goes for", () => {
    const empty = pick(wheel(of(foe, ALGERIA)), "bomb").ring!()[0];
    expect(empty.id).toBe("build_EMP Missile");
    expect(empty.off).toBe("refusal.emp_no_target");
    expect(empty.locked).toBe(false);

    const tile = of(foe, ALGERIA);
    const city = foe.buildUnit(UnitType.City, tile, {});
    const at = near([game.x(tile) + 5, game.y(tile)], (t) => t !== tile);
    const far = pick(wheel(at), "bomb").ring!()[0];
    expect(far.off).toBe("refusal.emp_no_launcher");

    me.buildUnit(UnitType.Farm, of(me, TUNIS), {});
    const shot = pick(wheel(at), "bomb").ring!()[0];
    expect(shot.off).toBeUndefined();
    expect(shot.title).toBe("radial_menu.emp_title");
    shot.run!();
    // At the building itself, wherever the click fell around it.
    expect(sent[0]).toEqual(
      new BuildUnitIntentEvent(UnitType.EmpMissile, city.tile()),
    );
  });
});

describe("what the moment calls for", () => {
  /** A quarter of my soldiers marches on `to`. */
  const invade = (from: Player, to: Player) => {
    war(from, to);
    return to.incomingAttacks().find((a) => a.attacker() === from)!;
  };

  test("their attack first, answered where it comes in", async () => {
    const attack = invade(foe, me);
    const w = wheel(of(foe, ALGERIA));
    expect(lines(w)[0]).toBe("repel");
    expect(w.head.state).toBe("radial_menu.state_attacking");
    said(w, "repel").run!();
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual(
      new SendAttackIntentEvent("foe_id", attack.troops(), null),
    );
    // The same from my own land, by the name of the attacker.
    expect(lines(wheel(of(me, TUNIS)))[0]).toBe("repel_name");
    // Not on the land of someone who has nothing to do with it.
    expect(lines(wheel(of(them, SICILY)))).not.toContain("repel");
  });

  test("a boat on its way here: the coast it aims at is held", () => {
    const beach = near(TUNIS, (t) => game.owner(t) === me && game.isShore(t));
    them.buildUnit(
      UnitType.TransportShip,
      near(SEA, (t) => game.isOcean(t)),
      { troops: 5_000, targetTile: beach },
    );
    for (const w of [wheel(of(them, SICILY)), wheel(of(me, TUNIS))]) {
      sent = [];
      said(w, "coast").run!();
      const march = sent.find((e) => e instanceof SendArmyIntentEvent)!;
      expect(march.tile).toBe(beach);
    }
    expect(lines(wheel(of(foe, ALGERIA)))).not.toContain("coast");
  });

  test("my own soldiers can be called back, on foot or at sea", () => {
    const attack = invade(me, foe);
    const boat = me.buildUnit(
      UnitType.TransportShip,
      near(SEA, (t) => game.isOcean(t)),
      { troops: 500, targetTile: of(foe, ALGERIA) },
    );
    const w = wheel(of(foe, ALGERIA));
    said(w, "recall").run!();
    said(w, "recall_boat").run!();
    expect(sent).toEqual([
      new CancelAttackIntentEvent(attack.id()),
      new CancelBoatIntentEvent(boat.id()),
    ]);
  });

  test("the border: soldiers where they are fewer, and a post that lacks", async () => {
    const tile = of(foe, ALGERIA);
    const w = await fullWheel(tile);
    expect(w.centre.detail).toBe("radial_menu.soldiers_against");
    expect(lines(w).slice(0, 2)).toEqual(["mass", "fortify"]);
    said(w, "mass").run!();
    const { tile: line } = sent[0] as SendArmyIntentEvent;
    expect(game.owner(line)).toBe(me);
    expect(
      game.neighbors(line).some((n) => game.owner(n) === foe),
      "on the border",
    ).toBe(true);

    said(w, "fortify").run!();
    const { unit, tile: post } = sent[1] as BuildUnitIntentEvent;
    expect(unit).toBe(UnitType.DefensePost);
    expect(game.owner(post)).toBe(me);
    expect(game.manhattanDist(post, line)).toBeGreaterThan(5);

    // Stronger there, a wall comes before still more soldiers.
    front = { mine: 9_000, theirs: 100 };
    expect(lines(await fullWheel(tile))[0]).toBe("fortify");
    me.buildUnit(UnitType.DefensePost, post, {});
    expect(lines(await fullWheel(tile))).not.toContain("fortify");
  });

  test("Protect: all that holds that border, from anywhere on their land", async () => {
    const ring = pick(await fullWheel(of(foe, ALGERIA)), "protect").ring!();
    expect(ids(ring)).toEqual(
      expect.arrayContaining([
        "mass",
        "build_Defense Post",
        "build_SAM Launcher",
        "borders",
      ]),
    );
    expect(ring.length).toBeLessThanOrEqual(6);
    // Across the sea, my coast is what faces them.
    const sea = pick(await fullWheel(of(them, SICILY)), "protect").ring!();
    expect(ids(sea)).toContain("defend");
    pick(sea, "mass").run!();
    expect(game.isOceanShore((sent[0] as SendArmyIntentEvent).tile)).toBe(true);
  });

  test("a building under the cursor: what puts it out, or down", () => {
    me.addGold(100_000_000n);
    const tile = of(foe, ALGERIA);
    foe.buildUnit(UnitType.MissileSilo, tile, {});
    me.buildUnit(UnitType.Farm, of(me, TUNIS), {});
    me.buildUnit(
      UnitType.MissileSilo,
      near(TUNIS, (t) => game.owner(t) === me && t !== of(me, TUNIS)),
      {},
    );
    executeTicks(game, 2);
    const w = wheel(tile);
    expect(w.head.state).toBe("unit_type.missile_silo");
    expect(lines(w).slice(0, 2)).toEqual(["emp", "atom"]);
    said(w, "emp").run!();
    expect(sent[0]).toEqual(
      new BuildUnitIntentEvent(UnitType.EmpMissile, tile),
    );
    // Away from it, the land is all there is to act on.
    const away = near(
      ALGERIA,
      (t) => game.owner(t) === foe && game.manhattanDist(t, tile) > 8,
    );
    expect(lines(wheel(away))).not.toContain("emp");
  });

  test("trade: stopped with an enemy, taken up again once at peace", () => {
    strike(me, them);
    const tile = of(them, SICILY);
    said(wheel(tile), "stop_trade").run!();
    expect(sent[0]).toEqual(
      new SendEmbargoIntentEvent(playerView(them) as any, "start"),
    );
    me.addEmbargo(them, false);
    expect(lines(wheel(tile))).not.toContain("stop_trade");
    game.wars().sign(me, them, game.ticks(), game.ticks() + 5_000);
    said(wheel(tile), "trade").run!();
    expect(sent[1]).toEqual(
      new SendEmbargoIntentEvent(playerView(them) as any, "stop"),
    );
  });

  test("a peace about to end is time to get ready", async () => {
    strike(me, foe);
    game.wars().sign(me, foe, game.ticks(), game.ticks() + 5_000);
    const tile = of(foe, ALGERIA);
    expect(lines(await fullWheel(tile))).toEqual([]);
    game.wars().sign(me, foe, game.ticks(), game.ticks() + 600);
    const w = await fullWheel(tile);
    expect(lines(w)).toEqual(["mass", "fortify"]);
    expect(said(w, "mass").why).toBe("wheel_now.peace_ends");
    expect(ids(w)).toContain("protect");
  });

  test("near a border of mine: the neighbour across it", async () => {
    const tile = near(
      TUNIS,
      (t) =>
        game.owner(t) === me &&
        game.neighbors(t).some((n) => game.owner(n) === foe),
    );
    const w = await fullWheel(tile);
    expect(lines(w)).toEqual(["from_here", "mass", "fortify"]);
    said(w, "from_here").run!();
    expect(sent[0]).toMatchObject({ targetID: "foe_id" });
  });

  test("on my port, a warship comes out of it", () => {
    const port = me.buildUnit(
      UnitType.Port,
      near(TUNIS, (t) => game.owner(t) === me && game.isShore(t)),
      {},
    );
    executeTicks(game, 2);
    const ship = said(wheel(port.tile()), "buy_warship");
    expect(ship.stay).toBe(true);
    ship.run!();
    const { unit, tile } = sent[0] as BuildUnitIntentEvent;
    expect(unit).toBe(UnitType.Warship);
    expect(game.isOcean(tile)).toBe(true);
    me.removeGold(me.gold());
    expect(said(wheel(port.tile()), "buy_warship").off).toBe("refusal.gold");
  });

  test("a friend under attack is helped where I touch the enemy", async () => {
    me.createAllianceRequest(them)!.accept();
    them.incomingAttacks = () => [
      {
        attacker: () => foe,
        target: () => them,
        id: () => "x",
        troops: () => 5_000,
        retreating: () => false,
      } as Attack,
    ];
    const w = await fullWheel(of(them, SICILY));
    expect(lines(w)).toEqual(["help", "write"]);
    said(w, "help").run!();
    expect(sent[0]).toMatchObject({ targetID: "foe_id" });
    said(w, "write").run!();
    expect(panel.openChat).toHaveBeenCalled();
  });

  test("the rim turns the share of my army", () => {
    const { share } = wheel(of(foe, ALGERIA));
    expect(share!.percent).toBe(30);
    share!.set(45);
    expect((sent[0] as AttackRatioEvent).attackRatio).toBeCloseTo(15);
  });
});

describe("the way in", () => {
  test("an island of a neighbour is landed on, not attacked at our border", () => {
    land(foe, [2086, 614], 0);
    const isle = near(SICILY, (t) => game.isLand(t) && !game.hasOwner(t), 200);
    foe.conquer(isle);
    expect(me.canAttack(isle)).toBe(true);
    const w = wheel(isle);
    expect(w.centre.id).toBe("boat");
  });

  test("it stays the same while the wheel is open", async () => {
    const tile = of(foe, ALGERIA);
    const spot = newSpot();
    expect(wheel(tile, undefined, 5, spot).centre.id).toBe("attack");
    const later = wheel(tile, (a) => (a.canAttack = false), 5, spot);
    expect(later.centre.id).toBe("attack");
    expect(later.centre.off).toBeDefined();
  });
});

describe("while a fire rages on the border", () => {
  test("no attack on foot: a boat goes instead, and the middle says why", () => {
    const tile = of(foe, ALGERIA);
    expect(wheel(tile).centre.id).toBe("attack");
    const fire = rageAt(game, WorldEventKind.ForestFire, of(me, TUNIS), 90);
    const { centre } = wheel(tile);
    expect(centre.id).toBe("boat");
    expect(centre.off).toBeUndefined();
    expect(centre.detail).toMatch(/^refusal\.closed_fire\n/);
    const stuck = wheel(tile, (a) => (a.buildableUnits = []));
    expect(stuck.centre.id).toBe("attack");
    expect(stuck.centre.off).toBe("refusal.closed_fire");
    // Some of the border is open again.
    fire.radius = 8;
    expect(wheel(tile).centre.id).toBe("attack");
  });
});

describe("where the water is narrow", () => {
  const MOROCCO: [number, number] = [1864, 644];
  const GIBRALTAR: [number, number] = [1862, 628];
  const STRAIT: [number, number] = [1862, 634];
  const bridge = "build_Military Bridge";

  test("a military bridge is sold on both banks and between them", () => {
    land(me, MOROCCO, 8);
    expect(ids(wheel(free(GIBRALTAR)))).toEqual(["boat", "air"]);
    expect(lines(wheel(free(GIBRALTAR)))).toEqual(["bridge"]);
    land(them, GIBRALTAR, 6);

    const across = of(them, GIBRALTAR);
    const item = said(wheel(across), "bridge");
    expect(item.off).toBeUndefined();
    expect(item.note).toBe("150K");
    item.run!();
    expect(sent[0]).toEqual(
      new BuildUnitIntentEvent(UnitType.MilitaryBridge, across),
    );
    expect(lines(wheel(near(STRAIT, (t) => game.isOcean(t))))).toContain(
      "bridge",
    );
    const home = pick(wheel(of(me, MOROCCO)), "build").ring!();
    expect(ids(home)).toContain(bridge);
  });

  /** Thrown from `from`'s side, open, and clicked in the middle of it. */
  const bridged = (from: Player, side: [number, number], to: TileRef) => {
    from.addGold(1_000_000n);
    game.addExecution(
      new ConstructionExecution(from, UnitType.MilitaryBridge, to),
    );
    executeTicks(game, BRIDGE_BUILD_TICKS + 20);
    const [unit] = from.units(UnitType.MilitaryBridge);
    const far = unit.targetTile()!;
    expect(game.owner(unit.tile())).toBe(from);
    expect(game.manhattanDist(unit.tile(), game.ref(...side))).toBeLessThan(20);
    const mid = game.ref(
      (game.x(unit.tile()) + game.x(far)) >> 1,
      (game.y(unit.tile()) + game.y(far)) >> 1,
    );
    expect(game.isLand(mid)).toBe(false);
    const mine = playerView(me) as unknown as PlayerView;
    const deck = deckAt(gameView(), mid)!;
    const tile = bankMeant(gameView(), mine, deck);
    const open = () =>
      wheel(tile, undefined, 5, {
        ...newSpot(),
        deck: deckAt(gameView(), mid)!,
      });
    return { unit, far, mid, tile, open };
  };

  test("the deck of my bridge: over it, or down with it", () => {
    land(me, MOROCCO, 8);
    land(them, GIBRALTAR, 6);
    const { unit, far, tile, open } = bridged(me, MOROCCO, of(them, GIBRALTAR));
    expect(tile).toBe(far);
    const w = open();
    expect(w.centre.id).toBe("attack");
    expect(w.centre.off).toBeUndefined();
    expect(ids(w)).toContain("info");
    // With a port, ships can support a war there: the ring stays whole.
    me.buildUnit(UnitType.Port, of(me, MOROCCO), {});
    expect(ids(open())).not.toContain("fleet_support");
    strike(me, them);
    expect(ids(open())).toContain("fleet_support");
    expect(ids(open()).length).toBeLessThanOrEqual(8);
    pick(w, "raze").run!();
    expect(sent[0]).toEqual(new SendDeleteUnitIntentEvent(unit.id()));
    // Both banks mine: it is only a building of mine.
    for (const t of Array.from(them.tiles())) me.conquer(t);
    const mine = playerView(me) as unknown as PlayerView;
    const deck = unitView(unit) as unknown as UnitView;
    expect(bankMeant(gameView(), mine, deck)).toBe(unit.tile());
  });

  test("the deck of an enemy's bridge: what breaks it, and the way over it", () => {
    land(me, MOROCCO, 8);
    land(them, GIBRALTAR, 6);
    const { unit, mid, tile, open } = bridged(them, GIBRALTAR, of(me, MOROCCO));
    expect(tile).toBe(unit.tile());
    const w = open();
    expect(w.head.state).toBe("unit_type.military_bridge");
    expect(w.centre.id).toBe("attack");
    expect(w.centre.off).toBeUndefined();
    expect(ids(w)).toContain("bomb");
    expect(ids(w)).not.toContain("raze");
    // The strikes aimed over the water hit it at the bank it is held from.
    const ctx = { game: gameView(), me: playerView(me) as never };
    for (const order of ["salvo", "bombers", "saturation"] as const) {
      expect(aimedTile(ctx, order, mid)).toBe(unit.tile());
    }
    expect(aimedTile(ctx, "fleet", mid)).toBe(mid);
  });

  test("not where the sea is wide, nor toward a country at peace", () => {
    expect(lines(wheel(of(them, SICILY)))).not.toContain("bridge");
    land(me, [1890, 680], 12);
    const inland = pick(wheel(game.ref(1890, 680)), "build").ring!();
    expect(ids(inland)).toContain("build_City");
    expect(ids(inland)).not.toContain(bridge);

    land(me, MOROCCO, 8);
    land(them, GIBRALTAR, 6);
    game.wars().sign(me, them, game.ticks(), game.ticks() + 1_000);
    expect(lines(wheel(of(them, GIBRALTAR)))).not.toContain("bridge");
  });
});

describe("on free land and at sea", () => {
  test("free land is taken from where one clicks", () => {
    const tile = free([2040, 676]);
    const w = wheel(tile);
    expect(ids(w)).toEqual(["boat", "air"]);
    expect(w.centre.off).toBeUndefined();
    w.centre.run!();
    expect(sent[0]).toEqual(
      new SendAttackIntentEvent(null, 0.3 * me.troops(), tile),
    );
  });

  test("the sea sells the ships, once they open", () => {
    const tile = near(SEA, (t) => game.isOcean(t));
    const sale = () => pick(wheel(tile), "ships").ring!();
    expect(ids(sale())).toEqual([
      "build_Warship",
      "build_Submarine",
      "build_Aircraft Carrier",
    ]);
    vi.spyOn(game.config(), "endgameOpensAtSeconds").mockReturnValue(1200);
    elapsed = 60;
    const early = pick(sale(), "build_Aircraft Carrier");
    expect(early.locked).toBe(true);
    expect(early.off).toBeDefined();
  });
});

describe("the orders to the fleet", () => {
  /** In the open, off Algeria: no passage and no coast near. */
  const OFFSHORE: [number, number] = [1955, 600];
  const PASSAGE = PASSAGES.findIndex((p) => p.id === "sicily");
  const water = (at: [number, number]) => near(at, (t) => game.isOcean(t));
  const passage = () => passageTiles(game)[PASSAGE]!;
  const coastOf = (p: Player, at: [number, number]) =>
    near(at, (t) => game.owner(t) === p && game.isOceanShore(t));

  function ship(
    p: Player,
    tile: TileRef,
    type: PlayerBuildableUnitType = UnitType.Warship,
  ): Unit {
    const unit = p.buildUnit(type as UnitType.Warship, tile, {
      patrolTile: tile,
    });
    return unit;
  }
  const fleet = (n: number) =>
    Array.from({ length: n }, (_, i) => ship(me, water([2010 + 4 * i, 618])));
  const looked = (): WheelSpot => ({ ...newSpot(), looked: true });
  /** The wheel once the engine has said what the orders would do now. */
  async function answered(tile: TileRef, spot?: WheelSpot) {
    clock += 1_000;
    await askAhead(paramsAt(tile, undefined, 5, spot));
    return wheel(tile, undefined, 5, spot);
  }
  const intent = () => (sent[sent.length - 1] as SendFleetIntentEvent).intent;
  let clock: number;
  beforeEach(() => {
    clock = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterEach(() => vi.restoreAllMocks());

  test("without a ship, each says so and sells one", async () => {
    const w = await answered(water(OFFSHORE));
    expect(ids([w.centre, ...w.items])).toEqual([
      "fleet_send",
      "fleet_hunt",
      "fleet_hold",
      "ships",
      "bomb",
    ]);
    for (const id of ["fleet_send", "fleet_hunt", "fleet_hold"]) {
      const { off, snag, fix } = pick(w, id);
      expect(off).toBe("refusal.fleet_no_ships");
      expect(snag).toBe("radial_menu.fleet_snag.no_ships");
      expect(fix).toBeDefined();
    }
    expect(w.share).toBeUndefined();
  });

  test("at sea they go there, as many as the rim says, and tell how long", async () => {
    fleet(3);
    const tile = water(OFFSHORE);
    const w = await answered(tile);
    expect(w.centre.id).toBe("fleet_send");
    expect(w.centre.note).toBeDefined();
    expect(w.centre.detail).toContain("fleet_forecast.there_in");
    w.centre.run!();
    expect(intent()).toEqual({
      type: "fleet_order",
      order: "send",
      tile,
      warships: 2,
      submarines: 0,
      carriers: 0,
    });
    pick(w, "fleet_hunt").run!();
    expect(intent()).toMatchObject({ order: "hunt", tile, warships: 2 });
    // One notch of the rim, one ship.
    expect(w.share!.percent).toBeCloseTo((2 / 3) * 100);
    expect(w.share!.step).toBeCloseTo(100 / 3);
  });

  test("a passage clicked is closed; from afar, the nearest is shown", async () => {
    fleet(2);
    const w = await answered(passage());
    expect(w.centre.id).toBe("fleet_hold");
    expect(w.centre.off).toBeUndefined();
    expect(w.centre.detail).toContain("fleet_forecast.about_hold");
    expect(ids(w)).toContain("fleet_send");
    w.centre.run!();
    expect(intent()).toMatchObject({ order: "hold", tile: passage() });

    const far = pick(await answered(water(OFFSHORE)), "fleet_hold");
    expect(far.off).toBe("refusal.fleet_no_passage");
    far.fix!.run();
    expect(sent[sent.length - 1]).toEqual(
      new GoToPositionEvent(game.x(passage()), game.y(passage())),
    );
  });

  test("an enemy ship is sunk; one of a country at peace with me, not first", async () => {
    fleet(3);
    const tile = water(OFFSHORE);
    const prey = ship(foe, tile);
    const calm = await answered(tile);
    expect(calm.centre.id).toBe("fleet_send");
    expect(pick(calm, "fleet_sink").detail).toContain("fleet_opens_war");
    declareWar(game, me, foe);
    const w = await answered(tile);
    expect(w.centre.id).toBe("fleet_sink");
    expect(w.centre.detail).not.toContain("fleet_opens_war");
    expect(ids(w).length).toBeLessThanOrEqual(8);
    w.centre.run!();
    expect(intent()).toEqual({ type: "sink_ship", unitID: prey.id() });
    // Gone while the wheel was open: the middle stays, and says so.
    const spot = newSpot();
    await answered(tile, spot);
    prey.delete(false);
    const late = await answered(tile, spot);
    expect(late.centre.id).toBe("fleet_sink");
    expect(late.centre.off).toBe("radial_menu.fleet_prey_gone");
  });

  test("a submarine under the water is never given away", async () => {
    const tile = water(OFFSHORE);
    const sub = ship(foe, tile, UnitType.Submarine);
    declareWar(game, me, foe);
    fleet(1);
    expect((await answered(tile)).centre.id).toBe("fleet_sink");
    sub.setTargetable(false);
    expect((await answered(tile)).centre.id).toBe("fleet_send");
  });

  test("on a country: the army is supported in a war, and only then", async () => {
    fleet(4);
    const tile = coastOf(foe, ALGERIA);
    const calm = pick(await answered(tile), "fleet_support");
    expect(calm.off).toBe("refusal.fleet_not_at_war");
    expect(calm.snag).toBe("radial_menu.fleet_snag.not_at_war");

    war(me, foe);
    const w = await answered(tile);
    expect(ids(w).length).toBeLessThanOrEqual(8);
    const support = pick(w, "fleet_support");
    expect(support.off).toBeUndefined();
    support.run!();
    expect(intent()).toMatchObject({ order: "support", tile, warships: 2 });
    // Its rim counts ships, that of the wheel soldiers.
    expect(support.share!.step).toBe(25);
    expect(w.share!.percent).toBe(30);
  });

  test("soldiers land behind the fleet where guns wait for them", async () => {
    const tile = coastOf(them, SICILY);
    fleet(3);
    const open = await answered(tile, looked());
    expect(open.centre.icon).toContain("boat");
    // The other way is one click away too.
    expect(said(open, "land_fleet").off).toBeUndefined();

    them.buildUnit(UnitType.CoastalBattery, tile, {});
    const w = await answered(tile, looked());
    expect(w.centre.id).toBe("boat");
    expect(w.centre.icon).toContain("landing");
    expect(w.centre.detail).toContain("fleet_forecast.silence");
    w.centre.run!();
    expect(intent()).toMatchObject({ order: "land", tile, share: 0.3 });
    said(w, "land_boat").run!();
    expect(sent[sent.length - 1]).toBeInstanceOf(SendBoatAttackIntentEvent);
  });

  test("submarines alone hold no passage, and it says so", async () => {
    ship(me, water([2010, 618]), UnitType.Submarine);
    const w = await answered(passage());
    expect(w.centre.off).toBe("refusal.fleet_no_crew");
    expect(pick(w, "fleet_send").off).toBeUndefined();
  });

  test("across an ocean, a landing takes the carrier along, or needs one", async () => {
    land(them, BRAZIL, 9);
    const tile = coastOf(them, BRAZIL);
    fleet(2);
    const lonely = await answered(tile, looked());
    expect(pick(lonely, "boat").off).toBe("refusal.needs_carrier_none");
    ship(me, water([2000, 618]), UnitType.AircraftCarrier);
    said(await answered(tile, looked()), "land_fleet").run!();
    expect(intent()).toMatchObject({ order: "land", carriers: 1 });
  });

  test("ships on a mission can be called back, from the sea or the country", async () => {
    fleet(3);
    war(me, foe);
    const tile = coastOf(foe, ALGERIA);
    for (const order of ["support", "hold"] as const) {
      game.addExecution(
        new FleetOrderExecution(me, {
          order,
          tile: order === "hold" ? passage() : tile,
          ships: [1, 0, 0],
        }),
      );
    }
    // Their missions are told once a second.
    executeTicks(game, 12);
    const back = (await answered(tile)).now!.filter((l) =>
      l.id.startsWith("now_call_off_"),
    );
    expect(back.map((l) => l.why)).toEqual(["fleet_mission.support"]);
    const [strait] = lines(await answered(passage()));
    expect(strait).toBe("call_off_2");
    back[0].run!();
    expect(intent()).toEqual({
      type: "fleet_change",
      id: 1,
      warships: 0,
      submarines: 0,
      carriers: 0,
    });
  });
});

describe("at home", () => {
  const inland = () =>
    near(
      [2036, 652],
      (t) =>
        game.owner(t) === me &&
        near([game.x(t), game.y(t)], (c) => game.isOcean(c), 200) !== t,
    );

  test("the army gathers there; the borders and the building sites are near", () => {
    const tile = inland();
    const w = wheel(tile);
    expect(w.centre.id).toBe("gather");
    w.centre.run!();
    const march = sent[0] as SendArmyIntentEvent;
    expect(march).toBeInstanceOf(SendArmyIntentEvent);
    expect(march.tile).toBe(tile);
    pick(w, "borders").run!();
    expect(sent[1]).toBeInstanceOf(SpreadArmyEvent);
    // Nothing about myself, no weapon, nothing to raze where nothing stands.
    for (const id of ["info", "bomb", "raze", "upgrade", "air"]) {
      expect(ids(w)).not.toContain(id);
    }
  });

  test("only what this ground can hold is for sale, and buys it here", () => {
    const tile = inland();
    const ring = pick(wheel(tile), "build").ring!();
    expect(ids(ring)).toContain("build_City");
    for (const i of ring) expect(i.tone).toBe("build");
    const city = pick(ring, "build_City");
    expect(city.note).toBeDefined();
    if (city.off === undefined) {
      city.run!();
      expect(sent[0]).toMatchObject(
        new BuildUnitIntentEvent(UnitType.City, tile),
      );
    }
    // Resources are tied to their own regions.
    const sites = ids(ring).filter((id) => /Field|Mine|Oil|Vine/.test(id));
    for (const id of sites) {
      const unit = actions(tile).buildableUnits.find(
        (u) => `build_${u.type}` === id,
      )!;
      expect(unit.canBuild, id).not.toBe(false);
    }
  });

  test("a resource site says what it lacks: gold, room, a coast, the resource", () => {
    /** My land around a spot given on the thumbnail the regions use. */
    const spot = (tx: number, ty: number): TileRef => {
      const at: [number, number] = [
        Math.round((tx * game.width()) / 1030),
        Math.round((ty * game.height()) / 515),
      ];
      const tile = near(at, (t) => game.isLand(t) && !game.hasOwner(t));
      land(me, [game.x(tile), game.y(tile)], 20);
      return tile;
    };
    const RAND = spot(562, 342);
    const said = (tile: TileRef, type: UnitType) =>
      buildRefusal(
        gameView(),
        playerView(me) as unknown as PlayerView,
        me.buildableUnits(tile, [type as UnitType.GoldMine])[0],
        tile,
      ).key;
    const mine = (tile: TileRef) =>
      pick(pick(wheel(tile), "build").ring!(), "build_Gold Mine");

    me.addGold(100_000_000n);
    expect(mine(RAND).off).toBeUndefined();
    expect(mine(inland())).toBeUndefined();
    expect(said(inland(), UnitType.GoldMine)).toBe("resource_region");
    expect(said(RAND, UnitType.OilWell)).toBe("resource_region");

    // Like a city, it stays in the ring when only the gold is short.
    const gold = me.gold();
    me.removeGold(gold);
    expect(mine(RAND).off).toContain("refusal.gold");
    me.addGold(gold);

    const y = game.y(RAND);
    const cities: Unit[] = [];
    for (let dx = -20; dx <= 20; dx += 5) {
      for (let dy = -20; dy <= 20; dy += 5) {
        const t = game.ref(game.x(RAND) + dx, y + dy);
        cities.push(me.buildUnit(UnitType.City, t, {}, true));
      }
    }
    expect(said(RAND, UnitType.GoldMine)).toBe("too_close");
    for (const city of cities) city.delete(false);

    for (let i = 0; i < 3; i++) {
      them.buildUnit(UnitType.GoldMine, game.ref(game.x(RAND) + 40, y + i), {});
    }
    expect(said(RAND, UnitType.GoldMine)).toBe("resource_full");
  });

  test("on a building: it grows from the middle, with its price and gain", () => {
    const tile = inland();
    const city = me.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 2);
    const w = wheel(tile);
    expect(w.centre.id).toBe("upgrade");
    expect(w.centre.off).toBeUndefined();
    expect(w.centre.detail).toContain("building_gain.city");
    expect(w.head.state).toBe("unit_type.city");
    w.centre.run!();
    expect(sent[0]).toEqual(
      new SendUpgradeStructureIntentEvent(city.id(), UnitType.City),
    );
    expect(pick(w, "gather").off).toBeUndefined();
    pick(w, "raze").run!();
    expect(sent[1]).toEqual(new SendDeleteUnitIntentEvent(city.id()));

    me.removeGold(me.gold());
    const poor = wheel(tile);
    expect(poor.centre.id).toBe("upgrade");
    expect(poor.centre.off).toBeDefined();
    expect(poor.centre.poor).toBe(true);
    expect(poor.share).toBeUndefined();
  });

  test("the rim says by how many steps a building grows, up to ten", () => {
    const tile = inland();
    const city = me.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 2);
    me.addGold(1_000_000_000n);
    const spot = newSpot();
    const open = () => wheel(tile, undefined, 5, spot);
    const one = open();
    expect(one.share?.step).toBe(10);
    expect(one.share?.percent).toBe(10);
    one.share!.set(40);
    const four = open();
    expect(four.share?.percent).toBe(40);
    expect(four.centre.note).not.toBe(one.centre.note);
    four.centre.run!();
    expect(sent[0]).toEqual(
      new SendUpgradeStructureIntentEvent(city.id(), UnitType.City, 4),
    );
    // Its notches don't move with the gold while the wheel is open.
    me.removeGold(me.gold());
    expect(open().share?.percent).toBe(40);
    expect(open().centre.off).toBeDefined();
  });

  test("away from any building: the nearest one my gold makes larger", () => {
    const tile = inland();
    const city = me.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 2);
    const away = near(
      TUNIS,
      (t) => game.owner(t) === me && game.manhattanDist(t, tile) > 12,
    );
    const w = wheel(away);
    expect(w.centre.id).toBe("gather");
    const line = said(w, "grow");
    expect(line.off).toBeUndefined();
    line.run!();
    expect(sent[0]).toEqual(
      new SendUpgradeStructureIntentEvent(city.id(), UnitType.City),
    );
    // Nothing to say when it can't be paid.
    me.removeGold(me.gold());
    expect(lines(wheel(away))).not.toContain("grow");
  });

  test("a building under works doesn't take the middle, nor a defense post", () => {
    const tile = inland();
    const city = me.buildUnit(UnitType.City, tile, {});
    city.setUnderConstruction(true);
    expect(wheel(tile).centre.id).toBe("gather");
    city.delete(false);
    me.buildUnit(UnitType.DefensePost, tile, {});
    expect(wheel(tile).centre.id).toBe("gather");
  });

  test("a building just captured can be razed: nobody is building it", () => {
    const tile = inland();
    const city = foe.buildUnit(UnitType.City, tile, {});
    me.captureUnit(city);
    expect(city.isConverting()).toBe(true);
    expect(pick(wheel(tile), "raze").off).toBeUndefined();

    city.setUnderConstruction(true);
    vi.spyOn(city, "isConverting").mockReturnValue(false);
    expect(pick(wheel(tile), "raze").off).toBe("radial_menu.raze_building");
  });

  test("seen from afar, the building named still goes up a level", () => {
    const tile = inland();
    const city = me.buildUnit(UnitType.City, tile, {});
    executeTicks(game, 2);
    const away = game.ref(game.x(tile), game.y(tile) + 12);
    expect(actions(away).buildableUnits.some((u) => u.canUpgrade)).toBe(false);
    const upgrade = wheel(away, undefined, 30).centre;
    expect(upgrade.id).toBe("upgrade");
    expect(upgrade.off).toBeUndefined();
    upgrade.run!();
    expect(sent[0]).toEqual(
      new SendUpgradeStructureIntentEvent(city.id(), UnitType.City),
    );
  });

  test("an airport adds the flight, the coast adds its defence", () => {
    const tile = inland();
    me.buildUnit(UnitType.Airport, tile, {});
    executeTicks(game, 2);
    expect(ids(wheel(tile))).toContain("air");
    const shore = near(SEA, (t) => game.owner(t) === me && game.isShore(t));
    expect(ids(wheel(shore))).toContain("defend");
  });
});

describe("on a friend", () => {
  const ally = () => {
    const request = me.createAllianceRequest(them)!;
    request.accept();
    executeTicks(game, 1);
  };

  test("help, or betrayal", () => {
    ally();
    const w = wheel(of(them, SICILY));
    expect(w.head.tone).toBe("peace");
    expect(ids(w)).toEqual(["gold", "betray", "influence", "info"]);
    expect(w.centre.off).toBeUndefined();
    w.centre.run!();
    expect(sent[0]).toBeInstanceOf(SendDonateTroopsIntentEvent);
    pick(w, "betray").run!();
    expect(sent[1]).toBeInstanceOf(SendBreakAllianceIntentEvent);
    pick(w, "gold").run!();
    expect(panel.openSendGoldModal).toHaveBeenCalled();
  });

  test("a gift that would not arrive says why", () => {
    ally();
    me.addGold(1000n);
    const max = game.config().maxTroops(them);
    them.addTroops(max);
    expect(wheel(of(them, SICILY)).centre.off).toBe("refusal.army_full");
    expect(pick(wheel(of(them, SICILY)), "gold").off).toBeUndefined();
    me.donateGold(them, 10n);
    const after = wheel(of(them, SICILY));
    expect(pick(after, "gold").off).toBe("refusal.gift_wait");
    expect(after.centre.off).toBe("refusal.gift_wait");
    const never = wheel(of(them, SICILY), (a) => {
      a.interaction!.donationWait = 0;
    });
    expect(pick(never, "gold").off).toBe("radial_menu.cant_give");
  });

  test("an alliance about to end can be renewed, once", () => {
    ally();
    const at = (canExtend: boolean) =>
      wheel(of(them, SICILY), (a) => {
        a.interaction!.allianceInfo = {
          ...a.interaction!.allianceInfo!,
          inExtensionWindow: true,
          canExtend,
        };
      });
    const renew = pick(at(true), "renew");
    expect(renew.urgent).toBe(true);
    renew.run!();
    expect(sent[0]).toBeInstanceOf(SendAllianceExtensionIntentEvent);
    expect(pick(at(false), "renew").off).toBeDefined();
  });

  test("a friend who left the game is land to take like another's", () => {
    ally();
    them.markDisconnected(true);
    expect(wheel(of(them, SICILY)).centre.id).toBe("boat");
  });
});

test("before the start, the wheel only founds the country there", () => {
  spawning = true;
  const tile = free([2040, 676]);
  const w = wheel(tile);
  expect(w.items).toEqual([]);
  w.centre.run!();
  expect(sent[0]).toEqual(new SendSpawnIntentEvent(tile));
  expect(wheel(of(foe, ALGERIA)).centre.off).toBeDefined();
});
