import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { CARRIER_AIR_ZONE } from "@sovnation/engine-lib/game/Balance";
import { EventBus } from "@sovnation/shared/EventBus";
import { ReachController } from "../../../src/client/controllers/ReachController";
import {
  AlternateViewEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../../../src/client/InputHandler";
import {
  GUN_RING,
  GUN_SHORE,
  GUN_SIDE_SHIFT,
  type GunSquare,
} from "../../../src/client/render/frame/derive/GunWaters";
import type { Zone } from "../../../src/client/render/gl/passes/ZonePass";
import { armOrder, type UIState } from "../../../src/client/UIState";

const WIDE = 1000;

describe("ReachController", () => {
  let zones: readonly Zone[];
  let squares: readonly GunSquare[];
  let aim: { x: number; y: number } | null = null;
  let ui: UIState;
  let eventBus: EventBus;
  let controller: ReachController;

  const country = (id: number) => ({
    smallID: () => id,
    territoryColor: () => ({
      toRgb: () => ({ r: 18, g: 52, b: 86 }),
      toHex: () => "#123456",
    }),
    isFriendly: () => false,
    cosmetics: {},
    displayName: () => `Country ${id}`,
    isAlive: () => true,
    peaceUntil: () => 0,
  });
  const me = country(1);
  const foe = country(2);
  const unit = (
    id: number,
    type: UnitType,
    x: number,
    owner: ReturnType<typeof country>,
  ) => ({
    id: () => id,
    type: () => type,
    tile: () => 100 * WIDE + x,
    owner: () => owner,
    level: () => 1,
    isActive: () => true,
    isUnderConstruction: () => false,
    warshipState: () => ({ state: "patrolling" }),
    health: () => 100,
    maxHealth: () => 100,
  });
  const units = [
    unit(1, UnitType.AircraftCarrier, 100, foe),
    unit(2, UnitType.AircraftCarrier, 400, me),
    unit(3, UnitType.DefensePost, 600, me),
    unit(4, UnitType.DefensePost, 700, foe),
    unit(5, UnitType.City, 800, foe),
    unit(6, UnitType.CoastalBattery, 900, foe),
  ];
  /** The names written on the map. */
  const names = () => document.querySelector(".sov-carrier-tags")?.textContent;
  const circles = () => zones.flatMap((z) => z.circles.map((c) => c.x));
  const point = (x: number) => eventBus.emit(new MouseMoveEvent(x, 100));
  /** Ticks for as long as the pointer has to stay on something. */
  const rest = () => {
    controller.tick();
    vi.advanceTimersByTime(200);
    controller.tick();
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["performance"] });
    zones = [];
    squares = [];
    ui = { attackRatio: 0.2, ghostStructure: null } as UIState;
    eventBus = new EventBus();
    controller = new ReachController(
      {
        units: (...types: UnitType[]) =>
          units.filter((u) => types.includes(u.type())),
        myPlayer: () => me,
        x: (t: number) => t % WIDE,
        y: (t: number) => Math.floor(t / WIDE),
        isValidCoord: () => true,
        // The shore runs along y 100, the sea north of it.
        width: () => WIDE,
        height: () => 200,
        ref: (x: number, y: number) => y * WIDE + x,
        isShore: (t: number) => Math.floor(t / WIDE) === 100,
        isWater: (t: number) => t < 100 * WIDE,
        ownerID: () => 2,
        terrainVersion: () => 0,
        ticks: () => 1000,
        config: () => ({ defensePostRange: () => 30 }),
      } as never,
      eventBus,
      {
        scale: 2,
        onGlobe: () => false,
        screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
        worldToScreenCoordinates: () => ({ x: 200, y: 200 }),
      } as never,
      {
        setZones: (_: string, z: readonly Zone[]) => (zones = z),
        updateGunWaters: (_: string, s: readonly GunSquare[]) => (squares = s),
        setGunAim: (at: { x: number; y: number } | null) => (aim = at),
      } as never,
      ui,
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  it("shows no circle and no name by itself", () => {
    rest();
    expect(zones).toEqual([]);
    expect(names() ?? "").toBe("");
  });

  it("says whose the carrier under the pointer is, and only then", () => {
    point(100);
    rest();
    expect(names()).toBe("Country 2");
    point(600);
    rest();
    expect(names()).toBe("");
  });

  it("shows the zone of the carrier the pointer rests on, then lets go", () => {
    point(102);
    controller.tick();
    expect(zones).toEqual([]);
    rest();
    expect(zones).toHaveLength(1);
    expect(zones[0].circles).toEqual([{ x: 100, y: 100, r: CARRIER_AIR_ZONE }]);
    point(250);
    controller.tick();
    expect(zones).toEqual([]);
  });

  it("tells the coasts where a ship is about to be sent", () => {
    point(250);
    controller.tick();
    expect(aim).toBeNull();
    const mine = units[1];
    eventBus.emit(new UnitSelectionEvent(mine as never, true));
    controller.tick();
    expect(aim).toEqual({ x: 250, y: 100 });
    eventBus.emit(new UnitSelectionEvent(mine as never, false));
    controller.tick();
    expect(aim).toBeNull();
    for (const sent of [
      UnitType.TransportShip,
      UnitType.Warship,
      UnitType.Submarine,
      UnitType.AircraftCarrier,
    ] as const) {
      ui.ghostStructure = sent;
      controller.tick();
      expect(aim).toEqual({ x: 250, y: 100 });
    }
    ui.ghostStructure = UnitType.City;
    controller.tick();
    expect(aim).toBeNull();
    armOrder(ui, "fleet");
    controller.tick();
    expect(aim).toEqual({ x: 250, y: 100 });
  });

  it("keeps the zone of a selected carrier", () => {
    const mine = units[1] as never;
    eventBus.emit(new UnitSelectionEvent(mine as never, true));
    controller.tick();
    expect(circles()).toEqual([400]);
    eventBus.emit(new UnitSelectionEvent(mine as never, false));
    controller.tick();
    expect(zones).toEqual([]);
  });

  it("shows every carrier while an order that flies is armed", () => {
    ui.airliftArmed = true;
    controller.tick();
    expect(circles()).toEqual([100, 400]);
    expect(names() ?? "").toBe("");
  });

  it("shows my own posts while I place another", () => {
    ui.ghostStructure = UnitType.DefensePost;
    controller.tick();
    expect(circles()).toEqual([600]);
  });

  it("lights the coast of the battery the pointer rests on, with no circle", () => {
    point(900);
    rest();
    expect(zones).toEqual([]);
    const lit = squares.flatMap((s) => [...(s.tiles ?? [])]);
    expect(lit.filter((b) => (b & GUN_RING) === GUN_SHORE)).toHaveLength(81);
    expect(lit.every((b) => b === 0 || ((b >> GUN_SIDE_SHIFT) & 3) === 1)).toBe(
      true,
    );
    squares = [];
    point(250);
    controller.tick();
    expect(squares.length).toBeGreaterThan(0);
    expect(squares.every((s) => s.tiles === null)).toBe(true);
  });

  it("draws nothing round what has no reach", () => {
    point(800);
    rest();
    expect(zones).toEqual([]);
  });

  it("hides with the other view", () => {
    point(100);
    rest();
    eventBus.emit(new AlternateViewEvent(true));
    controller.tick();
    expect(zones).toEqual([]);
  });
});
