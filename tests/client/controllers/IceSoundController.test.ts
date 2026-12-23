import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { IceSoundController } from "../../../src/client/controllers/IceSoundController";
import type { Heard } from "../../../src/client/sound/Ear";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import { PauseGameIntentEvent } from "../../../src/client/Transport";
import { listenIn, stubEar } from "../../util/soundStubs";

const ME = { smallID: () => 1 };

describe("IceSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let controller: IceSoundController;
  let near: Heard | null;
  let tick: number;
  let cues: { effect: string; tick: number }[];
  let gains: (number | undefined)[];
  /** Whether a ship of mine is there. */
  let mine: boolean;

  const game: any = {
    ticks: () => tick,
    myPlayer: () => ME,
    ownerID: () => 0,
    isValidCoord: () => true,
    nearbyUnits: () => (mine ? [{ unit: { owner: () => ME } }] : []),
    isCatchingUp: () => false,
    x: (t: number) => t % 100,
    y: (t: number) => Math.floor(t / 100),
    ref: (x: number, y: number) => y * 100 + x,
  };
  const step = (n = 1, news: object = {}) => {
    for (let i = 0; i < n; i++) {
      tick++;
      game.updatesSinceLastTick = () => (i === 0 ? news : {});
      controller.tick();
    }
  };
  const breaks = (by: UnitType | null, cells = 50) =>
    step(1, {
      [GameUpdateType.IceBroken]: [
        { by, tile: 10, cells: new Uint32Array(cells) },
      ],
    });
  const gives = (owner: number, broke = true) =>
    step(1, {
      [GameUpdateType.IceCrossing]: [{ owner, from: 10, to: 20, broke }],
    });
  const level = () => heard.beds.get("ice/opened")?.level ?? 0;

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    cues = [];
    gains = [];
    mine = true;
    eventBus.on(PlaySoundEffectEvent, (e) => {
      cues.push({ effect: e.effect, tick });
      gains.push(e.options?.gain);
    });
    near = { gain: 0.7, pan: 0.2 };
    tick = 0;
    controller = new IceSoundController(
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

  it("opens under a great bomb as its fire gets there, not before", () => {
    breaks(UnitType.HydrogenBomb);
    step(20);
    // 0.7 s after the blow, as it is drawn (iceOpens in EffectsDirector).
    expect(cues).toEqual([{ effect: "ice/shatter", tick: 8 }]);
  });

  it("has a hole of its own for a small one", () => {
    breaks(UnitType.CruiseMissile);
    expect(cues).toEqual([{ effect: "ice/hole", tick: 1 }]);
  });

  it("says nothing of what was broken before the game was opened", () => {
    breaks(null);
    step(20);
    expect(cues).toEqual([]);
  });

  it("grinds along a carrier for as long as it goes through", () => {
    for (let i = 0; i < 5; i++) breaks(UnitType.AircraftCarrier, 4);
    expect(level()).toBeCloseTo(0.7);
    eventBus.emit(new PauseGameIntentEvent(true));
    expect(level()).toBe(0);
    breaks(UnitType.AircraftCarrier, 4);
    expect(level()).toBeCloseTo(0.7);
    step(12);
    expect(level()).toBe(0);
    expect(cues).toEqual([]);
  });

  it("hears a warship break it blow by blow", () => {
    for (let i = 0; i < 3; i++) {
      breaks(UnitType.Warship, 2);
      step(5);
    }
    expect(cues.map((c) => c.effect)).toEqual(Array(3).fill("ice/step"));
  });

  it("murmurs what others break, away from my land and my ships", () => {
    mine = false;
    breaks(UnitType.CruiseMissile);
    breaks(UnitType.Warship, 2);
    expect(gains.map((g) => g!.toFixed(2))).toEqual(["0.14", "0.14"]);
    breaks(UnitType.AircraftCarrier, 4);
    expect(level()).toBeCloseTo(0.14);
  });

  it("loses my army under the ice wherever I look, others' in view", () => {
    near = null;
    gives(2);
    gives(1, false);
    expect(cues).toEqual([]);
    gives(1);
    near = { gain: 0.5, pan: 0 };
    gives(2);
    expect(cues.map((c) => c.effect)).toEqual([
      "ice/gives-way",
      "ice/gives-way",
    ]);
  });
});
