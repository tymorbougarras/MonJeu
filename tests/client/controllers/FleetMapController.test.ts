import type { FleetMissionStatus } from "@sovnation/engine-api/game/Fleets";
import { PASSAGE_RANGE } from "@sovnation/engine-lib/game/Passages";
import { HUNT_RANGE } from "@sovnation/engine-lib/game/SeaRules";
import { EventBus } from "@sovnation/shared/EventBus";
import { FleetMapController } from "../../../src/client/controllers/FleetMapController";
import {
  FleetPlannedEvent,
  FleetPointedEvent,
  ShowFleetEvent,
} from "../../../src/client/hud/FleetShares";
import { AlternateViewEvent } from "../../../src/client/InputHandler";
import type { Zone } from "../../../src/client/render/gl/passes/ZonePass";

describe("FleetMapController", () => {
  let missions: FleetMissionStatus[];
  let zones: readonly Zone[];
  let eventBus: EventBus;
  let controller: FleetMapController;

  const mission = (id: number, order: FleetMissionStatus["order"]) => ({
    id,
    order,
    tile: 0,
    place: id * 1000 + 5,
    target: 0,
    wanted: [1, 0, 0] as [number, number, number],
    ships: [],
    mending: 0,
    stage: "there" as const,
    holding: [],
    gold: 0,
  });
  const tokens = () => [
    ...document.querySelectorAll<HTMLElement>(".fleet-token"),
  ];

  beforeEach(() => {
    missions = [mission(1, "hunt"), mission(2, "send")];
    zones = [];
    eventBus = new EventBus();
    controller = new FleetMapController(
      {
        myPlayer: () => ({
          isAlive: () => true,
          fleetMissions: () => missions,
        }),
        playerBySmallID: () => ({ isPlayer: () => false }),
        x: (t: number) => t % 1000,
        y: (t: number) => Math.floor(t / 1000),
      } as never,
      eventBus,
      {
        onGlobe: () => false,
        worldToScreenCoordinates: () => ({ x: 20, y: 30 }),
      } as never,
      { setZones: (_: string, z: readonly Zone[]) => (zones = z) } as never,
    );
    controller.init();
    controller.tick();
  });
  afterEach(() => controller.dispose());

  it("puts one small token where each mission is, and no circle", () => {
    expect(tokens().map((t) => t.dataset.tone)).toEqual(["sea", "sail"]);
    expect(zones).toEqual([]);
    missions = missions.slice(1);
    controller.tick();
    expect(tokens().map((t) => t.dataset.order)).toEqual(["send"]);
  });

  it("opens the mission of the token that is clicked", () => {
    const shown: (number | null)[] = [];
    eventBus.on(ShowFleetEvent, (e) => shown.push(e.mission));
    tokens()[0].click();
    expect(shown).toEqual([1]);
  });

  it("shows the waters of the mission looked at, as long as it is", () => {
    eventBus.emit(new FleetPointedEvent(1));
    expect(zones[0].circles).toEqual([{ x: 5.5, y: 1.5, r: HUNT_RANGE }]);
    eventBus.emit(new FleetPointedEvent(null));
    expect(zones).toEqual([]);
    tokens()[0].dispatchEvent(new Event("pointerenter"));
    expect(zones).toHaveLength(1);
    // Gone with its mission.
    missions = [];
    controller.tick();
    expect(zones).toEqual([]);
  });

  it("shows the waters of an order before it is given", () => {
    const plan = { order: "hold", place: 7003 } as const;
    eventBus.emit(new FleetPlannedEvent({ ...plan, ships: [1, 0, 0] }));
    expect(zones[0].circles).toEqual([{ x: 3.5, y: 7.5, r: PASSAGE_RANGE }]);
    eventBus.emit(new FleetPlannedEvent(null));
    expect(zones).toEqual([]);
  });

  it("leaves the map of the Space key alone", () => {
    eventBus.emit(new AlternateViewEvent(true));
    expect(tokens()).toEqual([]);
    eventBus.emit(new AlternateViewEvent(false));
    expect(tokens()).toHaveLength(2);
  });
});
