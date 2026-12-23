import { EventBus } from "@sovnation/shared/EventBus";
import { StorySoundController } from "../../../src/client/controllers/StorySoundController";
import type { Ear, Source } from "../../../src/client/sound/Ear";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import { playUiFx } from "../../../src/client/sovnation/fx/UiFx";
import type { Battle } from "../../../src/client/story/BattleWatch";
import type { BattleMoment, Hero } from "../../../src/client/story/Chronicle";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  FrontPageOutEvent,
  ShipMarkEvent,
  ShipNamedEvent,
  ShowStoryEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../../../src/client/story/StoryEvents";
import { listenIn, MURMUR } from "../../util/soundStubs";

const battle = { x: 5, y: 5 } as Battle & BattleMoment;
const ship = {} as Hero;
const place = { key: "Odesa", fr: "Odessa", x: 0, y: 0, sea: false };

describe("StorySoundController", () => {
  let eventBus: EventBus;
  let heard: ReturnType<typeof listenIn>;
  let played: PlaySoundEffectEvent[];
  let controller: StorySoundController;
  let inView: boolean;
  let catchingUp: boolean;
  let tick: number;

  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      tick++;
      controller.tick();
    }
  };
  const at = (source: Source = {}) => {
    const { least = 0, always = 0, others } = source;
    if (others) return inView ? { gain: 0.6 * MURMUR, pan: 0, others } : null;
    if (!inView) return always > 0 ? { gain: always, pan: 0 } : null;
    return { gain: Math.max(0.6, least, always), pan: 0 };
  };
  const ear = {
    at: (_: number, source?: Source) => at(source),
    atPoint: (_x: number, _y: number, source?: Source) => at(source),
  } as unknown as Ear;
  const cues = () => played.map((e) => e.effect);

  beforeEach(() => {
    heard = listenIn();
    eventBus = new EventBus();
    played = [];
    eventBus.on(PlaySoundEffectEvent, (e) => played.push(e));
    inView = true;
    catchingUp = false;
    tick = 0;
    controller = new StorySoundController(
      {
        isCatchingUp: () => catchingUp,
        ticks: () => tick,
        myPlayer: () => ({ smallID: () => 1 }),
      } as any,
      eventBus,
      ear,
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
  });

  it("names my battles aloud, others' lower, and only where I look", () => {
    eventBus.emit(new BattleNamedEvent(battle, place, 1, true));
    eventBus.emit(new BattleNamedEvent(battle, place, 1, false));
    inView = false;
    eventBus.emit(new BattleRememberedEvent(battle, false));
    eventBus.emit(new BattleRememberedEvent(battle, true));
    expect(cues()).toEqual([
      "state/battle-named",
      "state/battle-named",
      "state/battle-remembered",
    ]);
    expect(played[1].options!.gain!).toBeLessThan(played[0].options!.gain! / 2);
  });

  it("never tells where somebody else's ship is", () => {
    eventBus.emit(new ShipNamedEvent(ship, 5, false));
    eventBus.emit(new ShipMarkEvent(ship, 5, false));
    eventBus.emit(new FamousShipLostEvent(ship, 5, false, false));
    expect(cues()).toEqual([]);
    eventBus.emit(new ShipNamedEvent(ship, 5, true));
    eventBus.emit(new ShipMarkEvent(ship, 5, true));
    eventBus.emit(new FamousShipLostEvent(ship, 5, false, true));
    expect(cues()).toEqual([
      "state/ship-named",
      "state/ship-mark",
      "state/ship-famous-lost",
    ]);
  });

  it("is silent while the page catches up", () => {
    catchingUp = true;
    eventBus.emit(new BattleNamedEvent(battle, place, 1, true));
    eventBus.emit(new ShipNamedEvent(ship, 5, true));
    expect(cues()).toEqual([]);
  });

  it("says a wonder taken or lost, and nothing of what others do", () => {
    inView = false;
    eventBus.emit(new WonderTakenEvent(4, 5, 2, 1));
    eventBus.emit(new WonderTakenEvent(4, 5, 1, 2));
    eventBus.emit(new WonderTakenEvent(4, 5, 2, 3));
    expect(cues()).toEqual(["wonder/taken", "wonder/lost"]);
  });

  it("lets a wonder greet who keeps it, in the voice of its place", () => {
    eventBus.emit(new WonderPaysEvent(0, 5, 1));
    eventBus.emit(new WonderPaysEvent(1, 5, 2));
    inView = false;
    // Somebody else's, out of view; then mine.
    eventBus.emit(new WonderPaysEvent(9, 5, 2));
    eventBus.emit(new WonderPaysEvent(4, 5, 1));
    step();
    expect(cues()).toEqual(["wonder/eiffel"]);
    step(21);
    expect(cues().length).toBe(1);
    step();
    expect(cues()).toEqual(["wonder/eiffel", "wonder/colosseum"]);
    step(40);
    expect(cues()[2]).toBe("wonder/carthage");
    expect(cues().length).toBe(3);
  });

  it("has the press ready, and starts it with the page", () => {
    eventBus.emit(new ShowStoryEvent("film"));
    expect(heard.preloaded).toEqual([]);
    eventBus.emit(new ShowStoryEvent("page"));
    expect(heard.preloaded).toEqual(["state/front-page"]);
    expect(cues()).toEqual([]);
    eventBus.emit(new FrontPageOutEvent());
    expect(cues()).toEqual(["state/front-page"]);
    expect(played[0].options?.from).toBeUndefined();
  });

  it("only hears the sheet land when nothing moves", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    eventBus.emit(new FrontPageOutEvent());
    expect(played[0].options?.from).toBe(1.2);
    vi.unstubAllGlobals();
  });

  it("seals the end screen on the frame its effect starts", () => {
    const box = document.createElement("div");
    document.body.append(box);
    box.getBoundingClientRect = () => new DOMRect(0, 0, 100, 50);
    playUiFx("open", box);
    expect(heard.cues).toEqual([]);
    playUiFx("end", box);
    expect(heard.cues).toEqual(["ui/end"]);
    controller.dispose();
    playUiFx("end", box);
    expect(heard.cues).toEqual(["ui/end"]);
  });
});
