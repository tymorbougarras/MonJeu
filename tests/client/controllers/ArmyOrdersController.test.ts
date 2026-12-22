import {
  type ArmyPullUpdate,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { ArmyOrdersController } from "../../../src/client/controllers/ArmyOrdersController";
import {
  ArmyHoldEvent,
  MouseMoveEvent,
} from "../../../src/client/InputHandler";
import type { MapRenderer } from "../../../src/client/render/gl";
import { SendArmyIntentEvent } from "../../../src/client/Transport";
import type { UIState } from "../../../src/client/UIState";
import type { GameView } from "../../../src/client/view";

vi.mock("../../../src/client/Utils", async (original) => ({
  ...(await original<typeof import("../../../src/client/Utils")>()),
  translateText: (key: string, params: Record<string, unknown> = {}) =>
    [key, ...Object.values(params)].join(" "),
}));

type Held = NonNullable<ArmyPullUpdate["held"]>;

describe("ArmyOrdersController: the gauge while G is held", () => {
  let bus: EventBus;
  let controller: ArmyOrdersController;
  let ui: UIState;
  let updates: ArmyPullUpdate[];
  let sent: SendArmyIntentEvent[];
  const game = {
    myPlayer: () => ({
      isAlive: () => true,
      smallID: () => 1,
      troops: () => 1000,
    }),
    inSpawnPhase: () => false,
    playerBySmallID: () => ({
      isPlayer: () => true,
      displayName: () => "Spain",
    }),
    updatesSinceLastTick: () => ({ [GameUpdateType.ArmyPull]: updates }),
  } as unknown as GameView;

  const tell = (held: Partial<Held> | null) => {
    updates = [
      {
        type: GameUpdateType.ArmyPull,
        tick: 1,
        owner: 1,
        cells: [],
        values: [],
        flow: [],
        left: [],
        called: [],
        held:
          held === null
            ? null
            : {
                troops: 400,
                total: 1000,
                phase: 0,
                strike: -1,
                facing: -1,
                boat: false,
                barred: false,
                at: 7,
                wide: 5,
                muster: 7,
                ...held,
              },
        sent: null,
        landed: [],
        done: false,
      },
    ];
    controller.tick();
    updates = [];
  };
  const gauge = () =>
    document.querySelector<HTMLElement>(".sov-army-gauge.sag-on");
  const text = (cls: string) => gauge()!.querySelector(cls)!.textContent;

  beforeEach(() => {
    vi.useFakeTimers();
    updates = [];
    sent = [];
    bus = new EventBus();
    bus.on(SendArmyIntentEvent, (e) => sent.push(e));
    ui = { armyHold: true } as UIState;
    controller = new ArmyOrdersController(
      game,
      bus,
      { setArmyFocus: () => {} } as unknown as MapRenderer,
      ui,
    );
    controller.init();
    controller.tick();
    bus.emit(new MouseMoveEvent(300, 200));
  });

  afterEach(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  test("answers the press at once, at the cursor, then fills up", () => {
    expect(gauge()).toBeNull();
    bus.emit(new ArmyHoldEvent(true));
    expect(gauge()!.style.transform).toBe("translate(300px, 200px)");
    expect(text(".sag-label")).toBe("army_orders.gather");
    expect(text(".sag-share")).toMatch(/^0\s?% · /);
    tell({});
    vi.advanceTimersByTime(1500);
    expect(text(".sag-share")).toMatch(/^40\s?% · /);
    bus.emit(new MouseMoveEvent(340, 210));
    expect(gauge()!.style.transform).toBe("translate(340px, 210px)");
    bus.emit(new ArmyHoldEvent(false));
    expect(gauge()).toBeNull();
    vi.advanceTimersByTime(500);
    expect(document.querySelector(".sov-army-gauge")).toBeNull();
  });

  test("a press that grabs nobody shows nothing", async () => {
    ui.armyHold = false;
    bus.emit(new ArmyHoldEvent(true));
    await Promise.resolve();
    expect(gauge()).toBeNull();
  });

  test("over a country: whom, against how many, green or red", () => {
    bus.emit(new ArmyHoldEvent(true));
    tell({ phase: 1, strike: 2, facing: 300 });
    expect(text(".sag-label")).toBe("army_orders.attack Spain");
    expect(text(".sag-odds")).toMatch(/^army_orders.facing /);
    expect(gauge()!.dataset.kind).toBe("good");
    tell({ phase: 1, strike: 2, facing: 900 });
    expect(gauge()!.dataset.kind).toBe("bad");
    tell({ phase: 1 });
    expect(text(".sag-label")).toBe("army_orders.move");
    expect(text(".sag-odds")).toBe("");
    tell({ phase: 1, strike: 0 });
    expect(text(".sag-label")).toBe("army_orders.take");
    tell({ phase: 1, boat: true });
    expect(text(".sag-label")).toBe("army_orders.sail");
    tell({ phase: 1, barred: true });
    expect(text(".sag-label")).toBe("army_orders.barred");
    expect(gauge()!.dataset.kind).toBe("bad");
  });

  test("troops held since before a save or a reconnection are called off", () => {
    for (let i = 0; i < 30; i++) tell({});
    expect(sent.map((e) => [e.hold, e.tile])).toEqual([["cancel", 7]]);
    // Held here, they are mine to let go.
    sent.length = 0;
    bus.emit(new ArmyHoldEvent(true));
    for (let i = 0; i < 60; i++) tell({});
    expect(sent).toEqual([]);
  });
});
