import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { BridgeSoundController } from "../../../src/client/controllers/BridgeSoundController";
import type { Heard } from "../../../src/client/sound/Ear";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import { PauseGameIntentEvent } from "../../../src/client/Transport";
import { listenIn, stubEar } from "../../util/soundStubs";

const WIDTH = 200;
/** A bridge along a row, over the cells 12 and 13 of the living army. */
const NEAR = 100;
const FAR = 108;
const CELL = 13;

describe("BridgeSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let controller: BridgeSoundController;
  let near: Heard | null;
  let closed: boolean;
  let allied: boolean;
  let peaceUntil: number;
  let cues: string[];
  let tick: number;
  let owners: Map<number, object>;
  let taken: number[];
  let attacks: { targetID: number; troops: number; retreating: boolean }[];

  const country = (id: number) => ({
    smallID: () => id,
    isPlayer: () => true,
    troops: () => 1000,
    outgoingAttacks: () => (id === 1 ? attacks : []),
    isAlliedWith: () => allied,
    peaceUntil: () => (id === 1 ? peaceUntil : 0),
  });
  const ME = country(1);
  const FOE = country(2);
  const OTHER = country(3);

  const unit = {
    tile: () => NEAR,
    targetTile: () => FAR,
    isUnderConstruction: () => closed,
  };
  const game: any = {
    unit: () => unit,
    myPlayer: () => ME,
    owner: (t: number) => owners.get(t),
    width: () => WIDTH,
    x: (t: number) => t % WIDTH,
    y: (t: number) => Math.floor(t / WIDTH),
    ref: (x: number, y: number) => y * WIDTH + x,
    isCatchingUp: () => false,
    ticks: () => tick,
    recentlyUpdatedTiles: () => taken,
  };
  const step = (n = 1, news: object = {}) => {
    for (let i = 0; i < n; i++) {
      tick++;
      game.updatesSinceLastTick = () => news;
      controller.tick();
    }
  };
  const stands = (isActive = true) =>
    step(1, {
      [GameUpdateType.Unit]: [
        { id: 7, unitType: UnitType.MilitaryBridge, isActive },
      ],
    });
  /** My army's shade under the deck, as a step of the field gives it. */
  const shade = (value: number, owner = 1) =>
    step(1, {
      [GameUpdateType.ArmyField]: [
        { stepTicks: 5, owners: [owner], cells: [CELL], values: [value] },
      ],
    });
  const level = () => heard.beds.get("bridge/crossed")?.level ?? 0;

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    eventBus.on(PlaySoundEffectEvent, (e) => cues.push(e.effect));
    near = { gain: 1, pan: 0.3 };
    closed = false;
    allied = false;
    peaceUntil = 0;
    cues = [];
    tick = 0;
    taken = [];
    owners = new Map<number, object>([
      [NEAR, ME],
      [FAR, FOE],
    ]);
    attacks = [{ targetID: 2, troops: 1000, retreating: false }];
    controller = new BridgeSoundController(
      game,
      eventBus,
      stubEar(() => near),
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
  });

  it("is silent without a bridge, or without anyone on it", () => {
    step(5);
    attacks = [];
    stands();
    step(20);
    expect(heard.beds.size).toBe(0);
  });

  it("hears an attack go over it, from its side, until it is called off", () => {
    stands();
    step(20);
    expect(level()).toBeGreaterThan(0.6);
    expect(heard.beds.get("bridge/crossed")?.pan).toBeCloseTo(0.3);
    attacks[0].retreating = true;
    step(60);
    expect(level()).toBe(0);
  });

  it("hears nobody on it once the war is elsewhere", () => {
    stands();
    step(90);
    expect(level()).toBeGreaterThan(0.6);
    // Their front moves, at the other end of the country.
    taken = [150 * WIDTH + 100];
    step(120);
    expect(level()).toBe(0);
    taken = [30 * WIDTH + 104];
    step(20);
    expect(level()).toBeGreaterThan(0.6);
    taken = [];
    step(120);
    expect(level()).toBe(0);
  });

  it("hears both barriers fall with peace, and rise with it over", () => {
    attacks = [];
    stands();
    step(5);
    expect(cues).toEqual([]);
    peaceUntil = tick + 10;
    step(5);
    expect(cues).toEqual(["bridge/barred"]);
    step(10);
    expect(cues).toEqual(["bridge/barred", "bridge/reopen"]);
    allied = true;
    near = null;
    step(5);
    expect(cues.length).toBe(2);
  });

  it("finds a bridge already shut by peace as it is", () => {
    allied = true;
    stands();
    step(5);
    expect(cues).toEqual([]);
  });

  it("is louder with a great army than with a patrol", () => {
    stands();
    attacks[0].troops = 10;
    step(30);
    const patrol = level();
    attacks[0].troops = 9000;
    step(30);
    expect(level()).toBeGreaterThan(patrol + 0.2);
  });

  it("goes on while the rest of the attack follows onto the bank it took", () => {
    stands();
    step(20);
    const before = level();
    owners.set(FAR, ME);
    step(40);
    expect(level()).toBeCloseTo(before);
    step(100);
    expect(level()).toBe(0);
  });

  it("lets nobody pass while it is shut, nor once it is broken", () => {
    closed = true;
    stands();
    step(20);
    expect(level()).toBe(0);
    closed = false;
    step(20);
    expect(level()).toBeGreaterThan(0.6);
    stands(false);
    expect(level()).toBe(0);
  });

  it("is only heard where it is seen, and lower for others' wars", () => {
    stands();
    step(30);
    const mine = level();
    owners.set(NEAR, { ...OTHER, outgoingAttacks: () => attacks });
    step(30);
    expect(level()).toBeGreaterThan(0.05);
    expect(level()).toBeLessThan(mine * 0.3);
    near = null;
    step();
    expect(level()).toBe(0);
  });

  it("hears my army move between two banks of mine, not stand there", () => {
    owners.set(FAR, ME);
    attacks = [];
    stands();
    shade(20);
    step(5);
    expect(level()).toBe(0);
    for (const v of [60, 110, 170, 230]) {
      shade(v);
      step(4);
    }
    expect(level()).toBeGreaterThan(0.3);
    for (let i = 0; i < 20; i++) {
      shade(230);
      step(4);
    }
    expect(level()).toBe(0);
    // Someone else's army under the same bridge says nothing of mine.
    shade(0, 2);
    shade(200, 2);
    step(4);
    expect(level()).toBe(0);
  });

  it("falls silent when the game is paused", () => {
    stands();
    step(20);
    eventBus.emit(new PauseGameIntentEvent(true));
    expect(level()).toBe(0);
  });
});
