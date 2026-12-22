import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { FamousShipController } from "../../../src/client/controllers/FamousShipController";
import {
  AlternateViewEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../../../src/client/InputHandler";
import { drawnSize } from "../../../src/client/render/gl/units/UnitLooks";
import type { FamousShip } from "../../../src/client/render/types";
import type { Hero } from "../../../src/client/story/Chronicle";
import type { Chronicler } from "../../../src/client/story/Chronicler";
import { keepChronicler } from "../../../src/client/story/Recorder";
import type { TransformHandler } from "../../../src/client/TransformHandler";
import type { GameView, UnitView } from "../../../src/client/view";

vi.mock("../../../src/client/Translate", async (load) => ({
  ...(await load<object>()),
  getCurrentLanguage: () => "fr",
}));

function scene() {
  const me = { isFriendly: () => false };
  const foe = {};
  const ships: UnitView[] = [];
  const ship = (
    id: number,
    x: number,
    owner: object = me,
    type = UnitType.Warship,
    seen = true,
  ) => {
    const u = {
      id: () => id,
      type: () => type,
      tile: () => x,
      owner: () => owner,
      isActive: () => true,
      targetable: () => seen,
    } as unknown as UnitView;
    ships.push(u);
    return u;
  };
  const game = {
    myPlayer: () => me,
    isValidCoord: () => true,
    x: (tile: number) => tile,
    y: () => 0,
    units: (type: UnitType) => ships.filter((u) => u.type() === type),
  } as unknown as GameView;
  const heroes = new Map<number, Partial<Hero>>();
  keepChronicler(game, {
    hero: (id: number) => heroes.get(id),
  } as unknown as Chronicler);
  const shown: (FamousShip | null)[] = [];
  const bus = new EventBus();
  let globe = false;
  const controller = new FamousShipController(
    game,
    bus,
    {
      scale: 20,
      onGlobe: () => globe,
      screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
    } as unknown as TransformHandler,
    { setFamousShip: (s) => shown.push(s) },
  );
  controller.init();
  const now = vi.spyOn(performance, "now").mockReturnValue(1000);
  return {
    foe,
    ship,
    heroes,
    shown,
    bus,
    controller,
    last: () => shown[shown.length - 1],
    flyUp: () => (globe = true),
    point: (x: number) => {
      bus.emit(new MouseMoveEvent(x, 0));
      controller.tick();
      now.mockReturnValue(performance.now() + 200);
      controller.tick();
    },
  };
}

describe("FamousShipController", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the board of the ship under the pointer, then nothing", () => {
    const s = scene();
    s.ship(1, 10);
    s.ship(2, 50);
    s.heroes.set(1, { sunk: 3, transports: 1, name: "Intrepid" });
    s.point(10);
    expect(s.last()).toEqual({
      unit: 1,
      unitType: UnitType.Warship,
      sunk: 3,
      boats: 1,
      name: "L'INTRÉPIDE",
      mine: true,
    });
    // One that sank nobody has nothing to say.
    s.point(50);
    expect(s.last()).toBeNull();
    s.point(200);
    expect(s.shown).toHaveLength(2);
  });

  it("knows the ship by its bow as well as by its middle", () => {
    const s = scene();
    s.ship(1, 10);
    s.heroes.set(1, { sunk: 1, transports: 0, name: null });
    const half = drawnSize(UnitType.Warship, 20).length / 2;
    expect(half).toBeGreaterThan(2);
    s.point(10 + half * 0.8);
    expect(s.last()).toMatchObject({ unit: 1 });
    s.point(10 + half * 1.2);
    expect(s.last()).toBeNull();
  });

  it("does not light up what the pointer only crosses", () => {
    const s = scene();
    s.ship(1, 10);
    s.heroes.set(1, { sunk: 1, transports: 0, name: null });
    s.bus.emit(new MouseMoveEvent(10, 0));
    s.controller.tick();
    expect(s.shown).toEqual([]);
  });

  it("follows the pointer in a paused game, that has no ticks", () => {
    vi.useFakeTimers();
    const s = scene();
    s.ship(1, 10);
    s.heroes.set(1, { sunk: 1, transports: 0, name: null });
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    s.bus.emit(new MouseMoveEvent(10, 0));
    for (let i = 0; i < 3; i++) {
      now += 80;
      vi.advanceTimersByTime(80);
    }
    expect(s.last()).toMatchObject({ unit: 1 });
    // Then it rests: nothing goes on looking.
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it("shows the only ship selected, and not a whole fleet", () => {
    const s = scene();
    const [a, b] = [s.ship(1, 10), s.ship(2, 50)];
    s.heroes.set(1, { sunk: 2, transports: 0, name: null });
    s.bus.emit(new UnitSelectionEvent(a, true));
    s.controller.tick();
    expect(s.last()).toMatchObject({ unit: 1, name: null });
    s.bus.emit(new UnitSelectionEvent(null, true, [a, b]));
    s.controller.tick();
    expect(s.last()).toBeNull();
  });

  it("gives no hidden submarine away", () => {
    const s = scene();
    s.ship(1, 10, s.foe, UnitType.Submarine, false);
    s.heroes.set(1, { sunk: 5, transports: 0, name: "Emden" });
    s.point(10);
    expect(s.shown).toEqual([]);
  });

  it("shows nothing from space nor on the plain map", () => {
    const s = scene();
    s.ship(1, 10);
    s.heroes.set(1, { sunk: 5, transports: 0, name: "Emden" });
    s.point(10);
    s.bus.emit(new AlternateViewEvent(true));
    s.controller.tick();
    expect(s.last()).toBeNull();
    s.bus.emit(new AlternateViewEvent(false));
    s.controller.tick();
    expect(s.last()).not.toBeNull();
    s.flyUp();
    s.controller.tick();
    expect(s.last()).toBeNull();
  });
});
