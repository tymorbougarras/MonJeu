import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { EventBus } from "@sovnation/shared/EventBus";
import { InfluenceSoundController } from "../../../src/client/controllers/InfluenceSoundController";
import type { Heard } from "../../../src/client/sound/Ear";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import { PauseGameIntentEvent } from "../../../src/client/Transport";
import { listenIn, stubEar } from "../../util/soundStubs";

const ME = 1;
const PREY = 2;
const ID = 40;

describe("InfluenceSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let controller: InfluenceSoundController;
  let near: Heard | null;
  let tick: number;
  let on: Map<number, { id: number; [k: string]: unknown }[]>;
  let own: { id: number }[];
  let attacks: { targetID: number; retreating: boolean }[];
  let played: { effect: string; tick: number; gain: number }[];
  let asked: number[];

  const country = (id: number) => ({
    smallID: () => id,
    isPlayer: () => true,
    influence: () => ({ on: on.get(id) ?? [], own: id === ME ? own : [] }),
    outgoingAttacks: () => attacks,
    nameLocation: () => ({ x: 50, y: 0, size: 3 }),
    units: (type: UnitType) =>
      type === UnitType.Port
        ? [70, 90, 10].map((t) => ({ tile: () => t }))
        : [],
  });
  const game: any = {
    ticks: () => tick,
    myPlayer: () => country(ME),
    playerBySmallID: (id: number) => country(id),
    isCatchingUp: () => false,
    isValidCoord: () => true,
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
  const tells = (
    event: InfluenceUpdate["event"],
    kind: InfluenceKind,
    target: number,
    more: object = {},
  ) =>
    step(1, {
      [GameUpdateType.Influence]: [{ event, kind, id: ID, target }],
      ...more,
    });
  const begins = (
    kind: InfluenceKind,
    target: number,
    lasts: number,
    more: object = {},
  ) => {
    const since = tick + 1;
    const i = { id: ID, kind, since, until: since + lasts, tile: 5, other: 0 };
    on.set(target, [{ ...i, pot: 0, ...more }]);
    tells("began", kind, target);
  };
  const cues = () => played.map((p) => p.effect);
  const rifles = () => heard.beds.get("influence/guerrilla")?.level ?? 0;

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    played = [];
    asked = [];
    eventBus.on(PlaySoundEffectEvent, (e) =>
      played.push({ effect: e.effect, tick, gain: e.options?.gain ?? 1 }),
    );
    near = { gain: 0.8, pan: 0 };
    tick = 0;
    on = new Map();
    own = [];
    attacks = [];
    const ear = stubEar((tile) => {
      asked.push(tile);
      return near;
    });
    (ear as any).view = () => ({ left: 0, top: 0, right: 100, bottom: 2 });
    controller = new InfluenceSoundController(game, eventBus, ear);
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
  });

  it("puts the lights back before a cyberattack is over, once", () => {
    begins("cyberattack", ME, 320);
    step(400);
    expect(played.map(({ effect, tick }) => [effect, tick])).toEqual([
      ["influence/cyber-on", 1],
      ["influence/cyber-over", 301],
    ]);
    tells("ended", "cyberattack", ME);
    expect(played.length).toBe(2);
  });

  it("lands the mercenaries when they are seen ashore", () => {
    begins("mercenaries", PREY, 1300);
    step(83);
    expect(cues()).toEqual([]);
    step();
    expect(cues()).toEqual(["influence/mercenaries-land"]);
    tells("ended", "mercenaries", PREY);
    expect(cues()[1]).toBe("influence/mercenaries-leave");
  });

  it("tells land taken back from fighters chased away", () => {
    begins("guerrilla", ME, 600);
    tells("ended", "guerrilla", ME);
    begins("guerrilla", ME, 600);
    tells("broken", "guerrilla", ME);
    expect(cues().filter((c) => c !== "influence/guerrilla-on")).toEqual([
      "influence/guerrilla-won",
      "influence/guerrilla-lost",
    ]);
  });

  it("is heard anywhere when it concerns me, else in view and lower", () => {
    begins("embargo", PREY, 900);
    expect(played[0].gain).toBeCloseTo(0.16);
    near = null;
    begins("embargo", PREY, 900);
    expect(played.length).toBe(1);
    begins("embargo", ME, 900);
    expect(played[1].gain).toBeCloseTo(0.6);
    // Only my own screen knows that I paid for this one.
    own = [{ id: ID }];
    begins("embargo", PREY, 900);
    expect(played.length).toBe(3);
  });

  it("comes from the port nearest to the eye", () => {
    begins("embargo", PREY, 900);
    expect(asked).toEqual([70]);
  });

  it("tells me of a price on a head I could take, wherever it is", () => {
    near = null;
    const posted = {
      [GameUpdateType.DisplayEvent]: [
        {
          playerID: ME,
          message: "events_display.bounty_posted",
          focusPlayerID: PREY,
        },
      ],
    };
    on.set(PREY, [{ id: ID, kind: "bounty", since: 1, until: 3000, tile: 5 }]);
    tells("began", "bounty", PREY);
    expect(cues()).toEqual([]);
    tells("raised", "bounty", PREY, posted);
    expect(cues()).toEqual(["influence/bounty-on"]);
  });

  it("does not repeat every price put on the heads around me", () => {
    near = null;
    const posted = {
      [GameUpdateType.DisplayEvent]: [
        { message: "events_display.bounty_posted", playerID: ME },
      ],
    };
    on.set(PREY, [{ id: ID, kind: "bounty", since: 1, until: 9000, tile: 5 }]);
    const heard = () => cues().filter((c) => c === "influence/bounty-on");
    for (let n = 0; n < 4; n++) {
      tells("raised", "bounty", PREY, posted);
      step(100);
    }
    expect(heard()).toHaveLength(1);
    step(900);
    tells("raised", "bounty", PREY, posted);
    expect(heard()).toHaveLength(2);
  });

  it("drops coins as I take the land that pays, not as others do", () => {
    begins("bounty", PREY, 3000, { pot: 1000 });
    const pays = (pot: number) => {
      on.get(PREY)![0].pot = pot;
      step(25);
    };
    pays(900);
    expect(cues()).toEqual(["influence/bounty-on"]);
    attacks = [{ targetID: PREY, retreating: false }];
    step(10);
    pays(800);
    // Land that pays all along a march isn't a purse shaken every second.
    pays(700);
    expect(cues().slice(1)).toEqual(["state/gold"]);
    for (let pot = 675; pot > 500; pot -= 25) pays(pot);
    expect(cues().slice(1)).toEqual(["state/gold", "state/gold"]);
  });

  it("keeps the rifles up while a guerrilla holds out in view", () => {
    begins("guerrilla", PREY, 600);
    expect(rifles()).toBe(0);
    step(60);
    expect(rifles()).toBeCloseTo(0.16);
    eventBus.emit(new PauseGameIntentEvent(true));
    expect(rifles()).toBe(0);
    step();
    expect(rifles()).toBeCloseTo(0.16);
    near = null;
    step();
    expect(rifles()).toBe(0);
  });

  it("finds what is under way in a saved game without starting it again", () => {
    on.set(ME, [
      { id: ID, kind: "cyberattack", since: -100, until: 60, tile: 5 },
    ]);
    tells("running", "cyberattack", ME);
    expect(cues()).toEqual([]);
    step(60);
    expect(cues()).toEqual(["influence/cyber-over"]);
  });
});
