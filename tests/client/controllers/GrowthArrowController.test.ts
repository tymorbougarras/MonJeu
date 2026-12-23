import {
  type BuildableUnit,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GrowthArrowController } from "../../../src/client/controllers/GrowthArrowController";
import {
  AlternateViewEvent,
  ContextMenuEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../../../src/client/InputHandler";
import { SendUpgradeStructureIntentEvent } from "../../../src/client/Transport";
import type { UIState } from "../../../src/client/UIState";

const WIDE = 1000;
const PRICE = 125_000n;

describe("GrowthArrowController", () => {
  let gold: bigint;
  let ui: UIState;
  let over: Element;
  let map: HTMLElement;
  let eventBus: EventBus;
  let controller: GrowthArrowController;
  let sent: SendUpgradeStructureIntentEvent[];
  let me: ReturnType<typeof country>;
  let now: number;
  let units: ReturnType<typeof building>[];

  function country(id: number) {
    return {
      smallID: () => id,
      isAlive: () => true,
      gold: () => gold,
      buildables: vi.fn(
        async () =>
          [
            { type: UnitType.City, cost: PRICE, upgradeCosts: [PRICE] },
          ] as unknown as BuildableUnit[],
      ),
    };
  }

  const building = (
    id: number,
    x: number,
    owner: unknown,
    type: UnitType = UnitType.City,
  ) => ({
    id: () => id,
    type: () => type,
    level: vi.fn(() => 2),
    tile: () => 100 * WIDE + x,
    owner: () => owner,
    isActive: () => true,
    isUnderConstruction: () => false,
    markedForDeletion: vi.fn((): number | false => false),
    isConverting: () => false,
    isDisabled: () => false,
    secondsOff: () => 0,
    createdAt: () => 0,
  });

  /** The pointer goes there and rests long enough. */
  const rests = async (x: number, y = 100) => {
    eventBus.emit(new MouseMoveEvent(x, y));
    // The engine is asked the price, then answers.
    for (let i = 0; i < 6; i++) {
      controller.tick();
      await vi.advanceTimersByTimeAsync(100);
    }
  };
  const arrow = () =>
    document.querySelector<HTMLButtonElement>(".sov-grow-arrow");

  beforeEach(() => {
    vi.useFakeTimers();
    gold = 200_000n;
    me = country(1);
    now = 1000;
    units = [
      building(1, 100, me),
      building(2, 300, country(2)),
      building(3, 500, me, UnitType.DefensePost),
    ];
    map = document.createElement("div");
    map.id = "game-input-overlay";
    document.body.append(map);
    over = map;
    document.elementFromPoint = () => over;
    ui = {
      attackRatio: 0.2,
      ghostStructure: null,
      rocketDirectionUp: false,
      upgradeMultiplier: 1,
    };
    eventBus = new EventBus();
    sent = [];
    eventBus.on(SendUpgradeStructureIntentEvent, (e) => sent.push(e));
    controller = new GrowthArrowController(
      {
        x: (t: number) => t % WIDE,
        y: (t: number) => Math.floor(t / WIDE),
        ticks: () => now,
        myPlayer: () => me,
        unit: (id: number) => units[id - 1],
        config: () => ({ isUnitDisabled: () => false }),
      } as never,
      eventBus,
      {
        scale: 1,
        onGlobe: () => false,
        screenToWorldCoordinatesFloat: (x: number, y: number) => ({ x, y }),
        worldToScreenCoordinates: ({ x, y }: { x: number; y: number }) => ({
          x,
          y,
        }),
      } as never,
      {
        buildingAt: (x: number) =>
          units.find((u) => Math.abs((u.tile() % WIDE) - x) < 8)?.id() ?? null,
      },
      ui,
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    map.remove();
    vi.useRealTimers();
  });

  it("comes over a building of mine I can pay for, and a click enlarges it", async () => {
    await rests(100);
    expect(arrow()).not.toBeNull();
    arrow()!.click();
    expect(sent).toEqual([
      new SendUpgradeStructureIntentEvent(1, UnitType.City, 1),
    ]);
  });

  it("does not come while the pointer only crosses", async () => {
    await rests(700);
    eventBus.emit(new MouseMoveEvent(100, 100));
    controller.tick();
    await vi.advanceTimersByTimeAsync(50);
    controller.tick();
    expect(arrow()).toBeNull();
  });

  it("asks the engine its price once a second, no more", async () => {
    await rests(100);
    await rests(101);
    await rests(100);
    // 1.8 seconds.
    expect(me.buildables.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it("stays away without the gold, from others' buildings and from those that never grow", async () => {
    gold = 1000n;
    await rests(100);
    expect(arrow()).toBeNull();
    gold = 200_000n;
    await rests(300);
    expect(arrow()).toBeNull();
    await rests(500);
    expect(arrow()).toBeNull();
  });

  it("goes when the gold is spent, and comes back with it", async () => {
    await rests(100);
    gold = 0n;
    await rests(100);
    expect(arrow()).toBeNull();
    gold = 200_000n;
    await rests(100);
    expect(arrow()).not.toBeNull();
  });

  it("waits for the pointer on its way to it, and goes when it leaves", async () => {
    await rests(100);
    // Off the building, just short of it.
    await rests(115, 96);
    expect(arrow()).not.toBeNull();
    // Its icon may be far below: it waits a little, never long.
    eventBus.emit(new MouseMoveEvent(130, 180));
    await vi.advanceTimersByTimeAsync(400);
    expect(arrow()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(arrow()).toBeNull();
  });

  it("leaves the map to an order, a building in hand, a panel or the names", async () => {
    await rests(100);
    ui.ghostStructure = UnitType.City;
    controller.tick();
    expect(arrow()).toBeNull();
    ui.ghostStructure = null;
    ui.marchArmed = true;
    await rests(100);
    expect(arrow()).toBeNull();
    ui.marchArmed = false;
    const panel = document.createElement("div");
    over = panel;
    await rests(100);
    expect(arrow()).toBeNull();
    over = map;
    await rests(100);
    expect(arrow()).not.toBeNull();
    eventBus.emit(new AlternateViewEvent(true));
    controller.tick();
    expect(arrow()).toBeNull();
  });

  it("goes to the building next to it as soon as the pointer rests there", async () => {
    units.push(building(4, 118, me, UnitType.Port));
    me.buildables.mockImplementation(async () =>
      [UnitType.City, UnitType.Port].map(
        (type) =>
          ({
            type,
            cost: PRICE,
            upgradeCosts: [PRICE],
          }) as never as BuildableUnit,
      ),
    );
    await rests(100);
    await rests(118, 112);
    arrow()!.click();
    expect(sent.map((e) => e.unitId)).toEqual([4]);
  });

  it("never comes under the pointer", async () => {
    await rests(107, 95);
    const [x] = /-?\d+/.exec(arrow()!.style.transform)!;
    expect(Number(x) - 107).toBeGreaterThanOrEqual(24);
  });

  it("follows the pointer in a paused game, which has no ticks", async () => {
    eventBus.emit(new MouseMoveEvent(100, 100));
    await vi.advanceTimersByTimeAsync(700);
    eventBus.emit(new MouseMoveEvent(101, 100));
    await vi.advanceTimersByTimeAsync(700);
    expect(arrow()).not.toBeNull();
    eventBus.emit(new MouseMoveEvent(700, 100));
    await vi.advanceTimersByTimeAsync(900);
    expect(arrow()).toBeNull();
  });

  it("asks for one level at a time", async () => {
    await rests(100);
    arrow()!.click();
    arrow()!.click();
    await rests(100);
    arrow()!.click();
    expect(sent).toHaveLength(1);
    // The level came.
    units[0].level.mockReturnValue(3);
    await rests(100);
    arrow()!.click();
    // It never came: one may ask again.
    now += 30;
    await rests(100);
    arrow()!.click();
    expect(sent).toHaveLength(3);
  });

  it("is not kept away by a box drawn round no ship", async () => {
    eventBus.emit(new UnitSelectionEvent(null, true, []));
    await rests(100);
    expect(arrow()).not.toBeNull();
    eventBus.emit(new UnitSelectionEvent(null, true, [{} as never]));
    await rests(100);
    expect(arrow()).toBeNull();
  });

  it("does not come over a building that is being pulled down", async () => {
    units[0].markedForDeletion.mockReturnValue(1200);
    await rests(100);
    expect(arrow()).toBeNull();
  });

  it("a right click on it still opens the wheel", async () => {
    const opened = vi.fn();
    eventBus.on(ContextMenuEvent, opened);
    await rests(100);
    arrow()!.dispatchEvent(
      new MouseEvent("contextmenu", { clientX: 120, clientY: 90 }),
    );
    expect(opened).toHaveBeenCalledWith(new ContextMenuEvent(120, 90));
  });
});
