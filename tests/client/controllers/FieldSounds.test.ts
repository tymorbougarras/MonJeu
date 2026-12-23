import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { EventBus, type GameEvent } from "@sovnation/shared/EventBus";
import { BurningGroundController } from "../../../src/client/controllers/BurningGroundController";
import {
  FrontSoundController,
  frontMix,
} from "../../../src/client/controllers/FrontSoundController";
import { OrderSoundController } from "../../../src/client/controllers/OrderSoundController";
import {
  Grade,
  GRADE_FROM,
} from "../../../src/client/render/gl/effects/warHeat";
import type { Heard } from "../../../src/client/sound/Ear";
import {
  PlaySoundEffectEvent,
  SetMusicMoodEvent,
} from "../../../src/client/sound/Sounds";
import {
  CancelAttackIntentEvent,
  CancelBoatIntentEvent,
  MoveWarshipIntentEvent,
  PauseGameIntentEvent,
  SendAirliftIntentEvent,
  SendArmyIntentEvent,
  SendAttackIntentEvent,
  SendGarrisonIntentEvent,
  SendSpawnIntentEvent,
  SendStrikeIntentEvent,
  SendTargetPlayerIntentEvent,
} from "../../../src/client/Transport";
import { listenIn, stubEar } from "../../util/soundStubs";

describe("FrontSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let moods: string[];
  let near: Heard | null;
  let taken: number[];
  let tick: number;
  let forts: boolean;
  let outgoing: object[];
  let incoming: object[];
  let myTroops: number;
  let foeTroops: number;
  let owner: (tile: number) => number;
  let controller: FrontSoundController;
  const level = (bed: string) => heard.beds.get(bed)?.level ?? 0;
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      tick++;
      controller.tick();
    }
  };
  const me: any = {
    isPlayer: () => true,
    isAlive: () => true,
    smallID: () => 1,
    troops: () => myTroops,
    outgoingAttacks: () => outgoing,
    incomingAttacks: () => incoming,
  };
  const foe: any = {
    isPlayer: () => true,
    troops: () => foeTroops,
    outgoingAttacks: () => incoming,
  };
  const blow = (from: number, to: number, troops: number) => ({
    attackerID: from,
    targetID: to,
    troops,
    retreating: false,
  });

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    moods = [];
    eventBus.on(SetMusicMoodEvent, (e) => moods.push(e.mood));
    near = { gain: 1, pan: 0.4 };
    // A line of tiles, not a square of them.
    taken = Array.from({ length: 20 }, (_, i) => i * 8);
    tick = 0;
    forts = false;
    myTroops = 1000;
    foeTroops = 5000;
    outgoing = [blow(1, 2, 1000)];
    incoming = [];
    owner = () => 1;
    controller = new FrontSoundController(
      {
        myPlayer: () => me,
        isCatchingUp: () => false,
        ticks: () => tick,
        recentlyUpdatedTiles: () => taken,
        ownerID: (t: number) => owner(t),
        ref: (x: number, y: number) => y * 1000 + x,
        isValidCoord: (x: number, y: number) =>
          x >= 0 && x < 1000 && y >= 0 && y < 1000,
        x: (t: number) => t % 1000,
        y: (t: number) => Math.floor(t / 1000),
        width: () => 1000,
        playerBySmallID: () => foe,
        playerViews: () => [me, foe],
        nearbyUnits: () =>
          forts
            ? [
                {
                  unit: {
                    isUnderConstruction: () => false,
                    owner: () => ({ smallID: () => 2 }),
                  },
                },
              ]
            : [],
      } as any,
      eventBus,
      stubEar(() => near),
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
  });

  it("is silent without a war", () => {
    outgoing = [];
    run(5);
    expect(heard.beds.size).toBe(0);
  });

  it("hears what they take from me, not what they take from others", () => {
    outgoing = [];
    incoming = [blow(2, 1, 9000)];
    foeTroops = 50000;
    owner = () => 2;
    run(100);
    for (const { level: l } of heard.beds.values()) expect(l).toBe(0);
    // My land starts four tiles further down.
    owner = (t) => (t >= 4000 ? 1 : 2);
    run(100);
    expect(
      Math.max(...[...heard.beds.values()].map((b) => b.level)),
    ).toBeGreaterThan(0.4);
  });

  it("melts one step into the next at the same loudness", () => {
    for (let heat = 0; heat <= 1; heat += 0.05) {
      const power = frontMix(heat).reduce((s, m) => s + m * m, 0);
      expect(power).toBeCloseTo(1);
    }
    expect(frontMix(0)).toEqual([1, 0, 0, 0]);
    expect(frontMix(1)).toEqual([0, 0, 0, 1]);
  });

  it("changes grade at the very heat the map does", () => {
    for (const g of [Grade.Skirmish, Grade.Battle, Grade.Furnace] as const) {
      const mix = frontMix(GRADE_FROM[g]);
      expect(mix[g]).toBeCloseTo(mix[g - 1]);
      expect(frontMix(GRADE_FROM[g] + 0.01)[g]).toBeGreaterThan(mix[g]);
      expect(frontMix(GRADE_FROM[g] + 0.1)[g]).toBe(1);
    }
  });

  it("hears boots in an empty country and a furnace when two crowds clash", () => {
    foeTroops = 0;
    run(60);
    expect(level("war/front-advance")).toBeGreaterThan(0.3);
    expect(level("war/front-battle")).toBe(0);
    foeTroops = 50000;
    outgoing = [blow(1, 2, 9000)];
    incoming = [blow(2, 1, 9000)];
    run(100);
    expect(level("war/front-furnace")).toBeGreaterThan(0.8);
    expect(level("war/front-battle")).toBeLessThan(0.3);
    expect(heard.beds.get("war/front-furnace")!.pan).toBeCloseTo(0.4, 1);
  });

  it("makes no battle of a small blow back between two great armies", () => {
    myTroops = 50000;
    foeTroops = 60000;
    incoming = [blow(2, 1, 800)];
    run(200);
    expect(level("war/front-battle")).toBe(0);
    expect(level("war/front-furnace")).toBe(0);
    expect(level("war/front-advance")).toBeGreaterThan(0.2);
  });

  it("catches fire over some seconds, not at the first shot", () => {
    outgoing = [blow(1, 2, 9000)];
    incoming = [blow(2, 1, 9000)];
    run(5);
    expect(level("war/front-furnace")).toBe(0);
    run(100);
    expect(level("war/front-furnace")).toBeGreaterThan(0.5);
  });

  it("is a rush where the line gives way fast", () => {
    run(60);
    expect(level("war/front-breakthrough")).toBeLessThan(0.05);
    taken = Array.from({ length: 64 }, (_, i) => (i % 8) + 1000 * (i >> 3));
    run(60);
    expect(level("war/front-breakthrough")).toBeGreaterThan(0.4);
  });

  it("is a siege where something fires back", () => {
    forts = true;
    run(80);
    const siege = level("war/front-siege");
    expect(siege).toBeGreaterThan(0.5);
    forts = false;
    run(120);
    expect(level("war/front-siege")).toBeLessThan(siege / 10);
  });

  it("dies away when nobody looks, and when it is over", () => {
    run(40);
    near = null;
    run(120);
    expect(level("war/front-battle")).toBeLessThan(0.02);
    near = { gain: 1, pan: 0 };
    run(40);
    outgoing = [];
    taken = [];
    run(60);
    for (const [, { level: l }] of heard.beds) expect(l).toBe(0);
  });

  it("goes quiet with the game", () => {
    run(40);
    eventBus.emit(new PauseGameIntentEvent(true));
    for (const { level: l } of heard.beds.values()) expect(l).toBe(0);
  });

  it("turns the music for a war that lasts, not for a skirmish", () => {
    foeTroops = 50000;
    run(100);
    expect(moods).toEqual([]);
    run(60);
    expect(moods).toEqual(["war"]);
    outgoing = [];
    run(500);
    expect(moods).toEqual(["war"]);
    run(120);
    expect(moods).toEqual(["war", "calm"]);
  });
});

describe("BurningGroundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let tick: number;
  let sea: boolean;
  let controller: BurningGroundController;
  let updates: object[];
  let events: object[];
  let mine: boolean;
  const level = () => heard.beds.get("war/burning")?.level ?? 0;
  const falls = (unitType: UnitType, pos: number, more = {}) => {
    updates = [
      { unitType, pos, isActive: false, reachedTarget: true, ...more },
    ];
    run(1);
    updates = [];
  };
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      tick++;
      controller.tick();
    }
  };

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    tick = 0;
    sea = false;
    mine = true;
    updates = [];
    events = [];
    controller = new BurningGroundController(
      {
        worldEvents: { all: () => events },
        myPlayer: () => ({ smallID: () => 1, units: () => [] }),
        ownerID: () => (mine ? 1 : 2),
        isValidCoord: () => true,
        ref: () => 0,
        x: () => 0,
        y: () => 0,
        nearbyUnits: () => [],
        ticks: () => tick,
        updatesSinceLastTick: () => ({ [GameUpdateType.Unit]: updates }),
        isWater: () => sea,
        isCatchingUp: () => false,
        euclideanDistSquared: (a: number, b: number) => (a - b) ** 2,
      } as any,
      eventBus,
      stubEar(() => ({ gain: 1, pan: 0 })),
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
  });

  it("hears a forest catch fire and burn, until it is out", () => {
    const fire = {
      kind: WorldEventKind.ForestFire,
      tile: 5,
      radius: 32,
      startAt: 20,
      endAt: 620,
    };
    events = [fire];
    run(20);
    expect(level()).toBe(0);
    run(40);
    expect(level()).toBeCloseTo(0.35);
    run(100);
    expect(level()).toBeCloseTo(0.7);
    events = [];
    run(1);
    expect(level()).toBe(0);
  });

  it("comes up behind the blast and dies with the glow", () => {
    falls(UnitType.HydrogenBomb, 100);
    expect(level()).toBe(0);
    run(25);
    const top = level();
    expect(top).toBeGreaterThan(0.8);
    run(120);
    expect(level()).toBeLessThan(top);
    expect(level()).toBeGreaterThan(0.2);
    run(140);
    expect(level()).toBe(0);
  });

  it("only murmurs over somebody else's land", () => {
    mine = false;
    falls(UnitType.HydrogenBomb, 100);
    run(25);
    expect(level()).toBeGreaterThan(0.1);
    expect(level()).toBeLessThan(0.21);
  });

  it("doesn't burn at sea, nor where the bomb was stopped", () => {
    falls(UnitType.AtomBomb, 100, { reachedTarget: false });
    sea = true;
    falls(UnitType.AtomBomb, 100);
    run(30);
    expect(level()).toBe(0);
  });

  it("makes one fire of the warheads that fall together", () => {
    falls(UnitType.MIRVWarhead, 100);
    run(30);
    const one = level();
    falls(UnitType.MIRVWarhead, 110);
    falls(UnitType.MIRVWarhead, 120);
    run(1);
    expect(level()).toBeGreaterThan(one * 2);
    expect(level()).toBeLessThanOrEqual(1);
  });

  it("goes quiet with the game", () => {
    falls(UnitType.HydrogenBomb, 100);
    run(30);
    eventBus.emit(new PauseGameIntentEvent(true));
    expect(level()).toBe(0);
  });
});

describe("OrderSoundController", () => {
  let eventBus: EventBus;
  let played: PlaySoundEffectEvent[];
  let me: object | null;
  let controller: OrderSoundController;
  const after = (event: GameEvent) => {
    played.length = 0;
    eventBus.emit(event);
    return played.map((e) => e.effect);
  };

  beforeEach(() => {
    eventBus = new EventBus();
    played = [];
    me = {};
    eventBus.on(PlaySoundEffectEvent, (e) => played.push(e));
    controller = new OrderSoundController(
      { myPlayer: () => me } as any,
      eventBus,
      stubEar((t) => (t === 5 ? { gain: 0.3, pan: 0.5 } : null)),
    );
    controller.init();
  });

  afterEach(() => controller.dispose());

  it("answers each order in its own voice", () => {
    const strike = (type: string) =>
      new SendStrikeIntentEvent({ type } as never);
    const orders: [GameEvent, string][] = [
      [new SendAttackIntentEvent("foe", 10), "order/attack"],
      [new SendAttackIntentEvent(null, 10), "order/expand"],
      [new CancelAttackIntentEvent("a"), "order/retreat"],
      [new MoveWarshipIntentEvent([1], 3), "order/ships"],
      [strike("coastal_strike"), "order/op-salvo"],
      [strike("bomb_run"), "order/op-bombers"],
      [strike("saturation"), "order/op-saturation"],
      [strike("landing"), "order/op-landing"],
      [strike("air_assault"), "order/op-assault"],
      [new SendAirliftIntentEvent(10, 3), "order/airlift"],
      [new SendArmyIntentEvent(10, 3), "order/defend"],
      [new SendTargetPlayerIntentEvent("foe"), "order/target"],
      [new SendGarrisonIntentEvent(10), "order/rally"],
      [new SendSpawnIntentEvent(3), "order/spawn"],
    ];
    for (const [event, cue] of orders) expect(after(event)).toEqual([cue]);
    expect(new Set(orders.map(([, cue]) => cue)).size).toBe(orders.length);
    expect(after(new CancelBoatIntentEvent(1))).toEqual(["order/retreat"]);
  });

  it("leaves key G to its boots", () => {
    expect(after(new SendArmyIntentEvent(0, 3, "cancel"))).toEqual([]);
  });

  it("comes from the side it is given on, never fainter", () => {
    after(new SendSpawnIntentEvent(5));
    expect(played[0].options).toEqual({ pan: 0.5 });
  });

  it("gives no orders to a spectator", () => {
    me = null;
    expect(after(new SendAttackIntentEvent("foe", 10))).toEqual([]);
  });

  it("pauses and resumes once each", () => {
    expect(after(new PauseGameIntentEvent(true))).toEqual(["state/pause"]);
    expect(after(new PauseGameIntentEvent(true))).toEqual([]);
    expect(after(new PauseGameIntentEvent(false))).toEqual(["state/resume"]);
  });
});
