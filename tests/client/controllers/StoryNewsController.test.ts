import type { WonderUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { StoryNewsController } from "../../../src/client/controllers/StoryNewsController";
import type { Battle } from "../../../src/client/story/BattleWatch";
import type { BattleMoment, Hero } from "../../../src/client/story/Chronicle";
import type { Chronicler } from "../../../src/client/story/Chronicler";
import { keepChronicler } from "../../../src/client/story/Recorder";
import {
  BattleNamedEvent,
  BattleRememberedEvent,
  FamousShipLostEvent,
  NewsEvent,
  ShipNamedEvent,
  WonderPaysEvent,
  WonderTakenEvent,
} from "../../../src/client/story/StoryEvents";
import type { GameView } from "../../../src/client/view/GameView";

vi.mock("../../../src/client/Translate", async (load) => ({
  ...(await load<object>()),
  getCurrentLanguage: () => "fr",
}));

const ME = 1;
const NAMES = ["", "Tymor", "Brésil", "États-Unis", "Mercenaires"];
const odessa = { key: "Odesa", fr: "Odessa", x: 0, y: 0, sea: false };

function scene() {
  const game = {
    myPlayer: () => ({ isAlive: () => true, smallID: () => ME }),
    playerBySmallID: (id: number) => ({
      isPlayer: () => true,
      displayName: () => NAMES[id],
      isMercenary: () => NAMES[id] === "Mercenaires",
    }),
    ref: (x: number, y: number) => y * 100 + x,
  } as unknown as GameView;
  const wonders = new Map<number, Partial<WonderUpdate>>();
  keepChronicler(game, {
    place: () => odessa,
    wonder: (n: number) => wonders.get(n),
    wondersOf: (id: number) =>
      [...wonders.values()].filter((w) => w.owner === id).length,
  } as unknown as Chronicler);
  const bus = new EventBus();
  const news: NewsEvent["news"][] = [];
  bus.on(NewsEvent, (e) => news.push(e.news));
  const controller = new StoryNewsController(game, bus);
  controller.init();
  return { bus, news, wonders, controller, last: () => news[news.length - 1] };
}

const battle = (over: Partial<BattleMoment>) =>
  ({
    x: 3,
    y: 2,
    nth: 1,
    attacker: 2,
    defender: ME,
    lostByAttacker: 50_000,
    lostByDefender: 20_000,
    shipsOfAttacker: 0,
    shipsOfDefender: 0,
    ...over,
  }) as BattleMoment;
const carthage = {
  unit: 9,
  of: ME,
  what: "warship",
  sunk: 3,
  transports: 2,
  name: "Carthage",
} as Hero;

describe("StoryNewsController", () => {
  it("tells the player's battles, and what each side lost", () => {
    const { bus, news, last } = scene();
    const fight = { x: 3, y: 2, attacker: 2, defender: ME } as Battle;
    bus.emit(new BattleNamedEvent(fight, odessa, 1, false));
    expect(news).toEqual([]);
    bus.emit(new BattleNamedEvent(fight, odessa, 1, true));
    expect(last()).toMatchObject({
      key: "events_display.battle_named",
      params: { battle: "Bataille d'Odessa", name: "le Brésil" },
      tile: 203,
    });
    bus.emit(new BattleNamedEvent({ ...fight, attacker: 4 }, odessa, 1, true));
    expect(last().params.name).toBe("une armée de mercenaires");
    bus.emit(new BattleRememberedEvent(battle({}), true));
    // The player defended: theirs are the attacker's.
    expect(last().key).toBe("events_display.battle_over");
    const { mine, theirs } = last().params;
    expect([mine, theirs]).toEqual(["2.00K", "5.00K"]);
    const atSea = { lostByAttacker: 0, lostByDefender: 0, shipsOfAttacker: 4 };
    bus.emit(new BattleRememberedEvent(battle(atSea), true));
    expect(last()).toMatchObject({
      key: "events_display.battle_over_at_sea",
      params: { mine: "0", theirs: "4" },
    });
  });

  it("tells the ships that earn a name, and how they end", () => {
    const { bus, news, last } = scene();
    bus.emit(new ShipNamedEvent(carthage, 7, true));
    expect(last()).toMatchObject({
      key: "events_display.ship_named",
      params: { ship: "Carthage", count: 5 },
    });
    bus.emit(new FamousShipLostEvent(carthage, 7, true, false));
    // Nothing says who sank it.
    expect(last()).toMatchObject({
      key: "events_display.ship_lost",
      insteadOfLoss: 9,
    });
    expect(Object.keys(last().params)).toEqual(["ship", "unit", "count"]);
    bus.emit(new FamousShipLostEvent({ ...carthage, of: 3 }, 7, false, true));
    expect(last()).toMatchObject({
      key: "events_display.ship_sunk",
      params: { of: "des États-Unis" },
    });
    bus.emit(new ShipNamedEvent(carthage, 7, false));
    bus.emit(new FamousShipLostEvent(carthage, 7, false, false));
    expect(news).toHaveLength(3);
  });

  it("tells the wonders won and lost, and when they pay", () => {
    const { bus, news, wonders, last } = scene();
    wonders.set(4, { owner: ME, held: false });
    bus.emit(new WonderTakenEvent(4, 7, 2, ME));
    expect(last().key).toBe("events_display.wonder_won");
    wonders.set(4, { owner: ME, held: true });
    bus.emit(new WonderPaysEvent(4, 7, ME));
    expect(last().key).toBe("events_display.wonder_pays");
    expect(last().params.gold).toMatch(/^2\s?%$/);
    for (const n of [5, 6, 7]) wonders.set(n, { owner: ME, held: true });
    bus.emit(new WonderTakenEvent(7, 7, 0, ME));
    expect(last().key).toBe("events_display.wonder_won_more");
    const so = news.length;
    bus.emit(new WonderPaysEvent(7, 7, ME));
    bus.emit(new WonderPaysEvent(1, 7, 2));
    bus.emit(new WonderTakenEvent(1, 7, 2, 3));
    expect(news).toHaveLength(so);
    bus.emit(new WonderTakenEvent(4, 7, ME, 0));
    expect(last().key).toBe("events_display.wonder_lost");
    bus.emit(new WonderTakenEvent(5, 7, ME, 2));
    expect(last()).toMatchObject({
      key: "events_display.wonder_lost_to",
      params: { name: "le Brésil" },
    });
  });

  it("says nothing once the game is left", () => {
    const { bus, news, controller } = scene();
    controller.dispose();
    bus.emit(new ShipNamedEvent(carthage, 7, true));
    expect(news).toEqual([]);
  });
});
