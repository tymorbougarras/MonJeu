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
import {
  setBedPlayer,
  setCuePlayer,
} from "../../../src/client/sound/CuePlayer";
import { SendArmyIntentEvent } from "../../../src/client/Transport";
import type { UIState } from "../../../src/client/UIState";
import type { GameView } from "../../../src/client/view";
import { stubEar } from "../../util/soundStubs";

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
  let cues: string[];
  let beds: Map<string, number>;
  let inView: boolean;
  const ear = stubEar(() => (inView ? { gain: 1, pan: 0.2 } : null));
  const me = {
    isAlive: () => true,
    smallID: () => 1,
    troops: () => 1000,
  };
  const game = {
    myPlayer: () => me,
    owner: () => me,
    isLand: () => true,
    inSpawnPhase: () => false,
    playerBySmallID: () => ({
      isPlayer: () => true,
      displayName: () => "Spain",
    }),
    updatesSinceLastTick: () => ({ [GameUpdateType.ArmyPull]: updates }),
  } as unknown as GameView;

  const tell = (
    held: Partial<Held> | null,
    more: Partial<ArmyPullUpdate> = {},
  ) => {
    updates = [
      {
        type: GameUpdateType.ArmyPull,
        tick: 1,
        owner: 1,
        walking: false,
        held:
          held === null
            ? null
            : {
                troops: 400,
                here: 400,
                total: 1000,
                phase: 0,
                strike: -1,
                facing: -1,
                odds: 0,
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
        army: null,
        ...more,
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
    cues = [];
    inView = true;
    beds = new Map();
    setCuePlayer({
      play: (cue) => cues.push(cue),
      preload: () => {},
      stop: () => {},
    });
    setBedPlayer({ set: (bed, level) => beds.set(bed, level) });
    bus = new EventBus();
    bus.on(SendArmyIntentEvent, (e) => sent.push(e));
    ui = { armyHold: true } as UIState;
    controller = new ArmyOrdersController(
      game,
      bus,
      { setArmyFocus: () => {} } as unknown as MapRenderer,
      ui,
      ear,
    );
    controller.init();
    controller.tick();
    bus.emit(new MouseMoveEvent(300, 200));
  });

  afterEach(() => {
    controller.dispose();
    setCuePlayer(null);
    setBedPlayer(null);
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
    tell({ phase: 1, strike: 2, facing: 300, odds: 1.4 });
    expect(text(".sag-label")).toBe("army_orders.attack Spain");
    expect(text(".sag-odds")).toMatch(/^army_orders.facing /);
    expect(gauge()!.dataset.kind).toBe("good");
    tell({ phase: 1, strike: 2, facing: 900, odds: 1 });
    expect(gauge()!.dataset.kind).toBe("bad");
    // Its border was taken meanwhile: no figure at all, rather than none left.
    tell({ phase: 1, strike: 2, facing: -1, odds: 0 });
    expect(gauge()!.dataset.kind).toBe("bad");
    expect(text(".sag-odds")).toBe("");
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

  test("it tells those who are there from those still on the way", () => {
    bus.emit(new ArmyHoldEvent(true));
    tell({ troops: 14_000_000, here: 3_400_000 }, { walking: true });
    expect(text(".sag-come")).toBe("army_orders.come 340K 1.1M");
    tell({ troops: 14_000_000, here: 13_900_000 });
    expect(text(".sag-come")).toBe("");
  });

  test("boots walk to the cursor, more of them the longer it is held", () => {
    bus.emit(new ArmyHoldEvent(true));
    expect(beds.get("order/march-few")).toBeGreaterThan(0.5);
    expect(beds.get("order/march-many")).toBe(0);
    tell({ troops: 800 }, { walking: true });
    expect(beds.get("order/march-many")).toBeGreaterThan(
      beds.get("order/march-few")!,
    );
  });

  test("against a country: the drum at once, the clash when they get there", () => {
    bus.emit(new ArmyHoldEvent(true));
    tell({}, { walking: true });
    bus.emit(new ArmyHoldEvent(false));
    tell(null, { sent: { tile: 9, strike: 2, boat: false } });
    expect(cues).toEqual(["order/attack"]);
    tell(null, { walking: true });
    expect(cues).toHaveLength(1);
    tell(null, { landed: [9, 300] });
    expect(cues).toEqual(["order/attack", "order/clash"]);
    expect(beds.get("order/march-many")).toBe(0);
    // Those who come in after them don't strike it again.
    tell(null, { landed: [9, 50], done: true });
    expect(cues).toHaveLength(2);
  });

  test("at home, or aboard, they only halt", () => {
    for (const sent of [
      { tile: 9, strike: -1, boat: false },
      { tile: 9, strike: 2, boat: true },
    ]) {
      cues.length = 0;
      bus.emit(new ArmyHoldEvent(true));
      tell({}, { walking: true });
      bus.emit(new ArmyHoldEvent(false));
      tell(null, { sent });
      tell(null, { landed: [9, 300], done: true });
      expect(cues[cues.length - 1]).toBe("order/halt");
      expect(cues).not.toContain("order/clash");
    }
  });

  test("called off, the boots stop and nothing strikes", () => {
    bus.emit(new ArmyHoldEvent(true));
    tell({}, { walking: true });
    bus.emit(new ArmyHoldEvent(false, true));
    expect(beds.get("order/march-few")).toBe(0);
    expect(beds.get("order/march-many")).toBe(0);
    expect(cues).toEqual([]);
  });

  test("sent out of view, they march and strike in silence", () => {
    bus.emit(new ArmyHoldEvent(true));
    tell({}, { walking: true });
    bus.emit(new ArmyHoldEvent(false));
    inView = false;
    tell(null, { sent: { tile: 9, strike: 2, boat: false } });
    tell(null, { walking: true });
    expect(beds.get("order/march-many")).toBe(0);
    tell(null, { landed: [9, 300] });
    // The order itself is always answered.
    expect(cues).toEqual(["order/attack"]);
  });
});
