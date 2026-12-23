import type {
  FleetCount,
  FleetMissionStatus,
} from "@sovnation/engine-api/game/Fleets";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  FleetPlannedEvent,
  FleetPointedEvent,
  ShowFleetEvent,
} from "../../src/client/hud/FleetShares";
import { FleetPanel } from "../../src/client/hud/layers/FleetPanel";
import { GoToPositionEvent } from "../../src/client/TransformHandler";
import {
  BuildUnitIntentEvent,
  SendFleetIntentEvent,
} from "../../src/client/Transport";
import type { UIState } from "../../src/client/UIState";

vi.mock("../../src/client/Utils", async (original) => ({
  ...(await original<object>()),
  translateText: (key: string, params?: object) =>
    params === undefined ? key : `${key} ${Object.values(params).join(" ")}`,
}));

const { Warship, Submarine, AircraftCarrier } = UnitType;

describe("Ma flotte", () => {
  let panel: FleetPanel;
  let eventBus: EventBus;
  let ui: UIState;
  let ships: UnitType[];
  let missions: FleetMissionStatus[];
  let gold: bigint;
  let orders: object[];
  let mending: number[];

  const mission = (
    id: number,
    order: FleetMissionStatus["order"],
    on: number[],
    wanted: FleetCount,
  ): FleetMissionStatus => ({
    id,
    order,
    tile: 0,
    place: 1234,
    target: 0,
    wanted,
    ships: on,
    mending: 0,
    stage: "there",
    holding: [],
    gold: 0,
  });

  const me = {
    isAlive: () => true,
    gold: () => gold,
    fleetMissions: () => missions,
    units: (...types: UnitType[]) =>
      ships.flatMap((type, id) =>
        types.includes(type)
          ? [
              {
                id: () => id,
                type: () => type,
                isActive: () => true,
                isUnderConstruction: () => false,
                warshipState: () => ({
                  state: mending.includes(id) ? "docked" : "patrolling",
                }),
              },
            ]
          : [],
      ),
    buildables: async () => [
      { type: Warship, cost: 450_000n },
      { type: Submarine, cost: 2_000_000n },
      { type: AircraftCarrier, cost: 4_000_000n },
    ],
  };
  const game = {
    myPlayer: () => me,
    ticks: () => 100,
    unit: () => undefined,
    playerBySmallID: () => ({ isPlayer: () => false }),
    x: (t: number) => t % 1000,
    y: (t: number) => Math.floor(t / 1000),
  };

  const $ = (what: string) => panel.querySelector<HTMLElement>(what);
  const all = (what: string) => [...panel.querySelectorAll<HTMLElement>(what)];
  const draw = async () => {
    panel.tick();
    await panel.updateComplete;
    await Promise.resolve();
    await panel.updateComplete;
  };

  beforeEach(async () => {
    ships = [Warship, Warship, Warship, Submarine];
    missions = [];
    gold = 10_000_000n;
    mending = [];
    orders = [];
    ui = { buildCategory: null } as UIState;
    eventBus = new EventBus();
    eventBus.on(SendFleetIntentEvent, (e) => orders.push(e.intent));
    panel = new FleetPanel();
    panel.game = game as never;
    panel.eventBus = eventBus;
    panel.uiState = ui;
    panel.init();
    document.body.append(panel);
    await draw();
  });
  afterEach(() => panel.remove());

  test("shows nothing without a ship, its title with one", async () => {
    expect($(".fleet-head")).not.toBeNull();
    expect($(".fleet-bar")).toBeNull();
    ships = [];
    await draw();
    expect($(".fleet-panel")).toBeNull();
  });

  test("opens by itself with a second mission, not with one", async () => {
    missions = [mission(1, "hunt", [0], [1, 0, 0])];
    await draw();
    expect($(".fleet-bar")).toBeNull();
    missions = [...missions, mission(2, "send", [1], [1, 0, 0])];
    await draw();
    expect(all(".fleet-part").map((b) => b.textContent?.trim())).toEqual([
      "1",
      "1",
      "2",
    ]);
    expect(all(".fleet-part").map((b) => b.dataset.tone)).toEqual([
      "sea",
      "sail",
      "info",
    ]);
  });

  test("makes room for the build menu", async () => {
    ui.buildCategory = "sea" as never;
    await draw();
    expect($(".fleet-panel")).toBeNull();
  });

  test("says how many are being mended, and nothing more of them", async () => {
    mending = [0, 1];
    await draw();
    expect($(".fleet-head")!.textContent).toContain("fleet_panel.mending 2");
  });

  test("a cut dragged gives ships to the mission beside it", async () => {
    missions = [
      mission(1, "hunt", [0], [1, 0, 0]),
      mission(2, "support", [1, 2], [2, 0, 0]),
    ];
    await draw();
    const bar = $(".fleet-bar")!;
    bar.getBoundingClientRect = () => ({ width: 400 }) as DOMRect;
    const pointer = (type: string, x: number) =>
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x });
    all(".fleet-cut")[0].dispatchEvent(pointer("pointerdown", 100));
    bar.dispatchEvent(pointer("pointermove", 190));
    await panel.updateComplete;
    // Seen before it is let go, and asked only then.
    expect($(".fleet-tip")!.textContent).toContain("+1");
    expect(all(".fleet-part").map((b) => b.textContent?.trim())).toEqual([
      "2",
      "1",
      "1",
    ]);
    expect(orders).toEqual([]);
    bar.dispatchEvent(pointer("pointerup", 190));
    const count = { submarines: 0, carriers: 0 };
    expect(orders).toEqual([
      { type: "fleet_change", id: 2, warships: 1, ...count },
      { type: "fleet_change", id: 1, warships: 2, ...count },
    ]);
  });

  test("a mission opened: plus, minus, see and cancel", async () => {
    missions = [mission(1, "hunt", [0], [1, 0, 0])];
    const seen: (number | null)[] = [];
    const looks: [number, number][] = [];
    eventBus.on(FleetPointedEvent, (e) => seen.push(e.mission));
    eventBus.on(GoToPositionEvent, (e) => looks.push([e.x, e.y]));
    eventBus.emit(new ShowFleetEvent(1));
    await draw();
    expect(seen).toEqual([1]);
    const [warships, submarines, carriers] = all(".fleet-kind").map((kind) =>
      [...kind.querySelectorAll("button")].map((b) => b.disabled),
    );
    expect(warships).toEqual([false, false]);
    expect(submarines).toEqual([true, false]);
    // None of them, and of no use to a hunt.
    expect(carriers).toEqual([true, true]);
    $(".fleet-kind button:last-child")!.click();
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ id: 1, warships: 2 });
    const [see, cancel] = all(".fleet-does button");
    see.click();
    expect(looks).toEqual([[234, 1]]);
    cancel.click();
    expect(orders[1]).toMatchObject({ id: 1, warships: 0, submarines: 0 });
  });

  test("Complete buys what the mission lost, at the price it says", async () => {
    missions = [mission(1, "hunt", [0, 1], [3, 1, 0])];
    ships = [Warship, Warship];
    const bought: UnitType[] = [];
    eventBus.on(BuildUnitIntentEvent, (e) => bought.push(e.unit));
    eventBus.emit(new ShowFleetEvent(1));
    await draw();
    await draw();
    const buy = $(".fleet-does .is-main") as HTMLButtonElement;
    expect(buy.textContent).toContain("2.45M");
    buy.click();
    expect(bought).toEqual([Warship, Submarine]);
    gold = 2_000_000n;
    await draw();
    panel.requestUpdate();
    await panel.updateComplete;
    expect(($(".fleet-does .is-main") as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  test("shows the order the wheel is aimed at, even folded", async () => {
    const plan = { order: "hunt", place: 5, ships: [2, 0, 0] } as const;
    eventBus.emit(new FleetPlannedEvent({ ...plan, ships: [2, 0, 0] }));
    await panel.updateComplete;
    expect(all(".fleet-part").map((b) => b.textContent?.trim())).toEqual([
      "2",
      "2",
    ]);
    expect(all(".fleet-part")[0].dataset.tone).toBe("sea");
    eventBus.emit(new FleetPlannedEvent(null));
    await panel.updateComplete;
    expect($(".fleet-bar")).toBeNull();
  });
});
