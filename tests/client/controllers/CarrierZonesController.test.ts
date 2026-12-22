import { EventBus } from "@sovnation/shared/EventBus";
import { CarrierZonesController } from "../../../src/client/controllers/CarrierZonesController";
import { AlternateViewEvent } from "../../../src/client/InputHandler";

describe("CarrierZonesController", () => {
  let onGlobe: boolean;
  let eventBus: EventBus;
  let controller: CarrierZonesController;

  const owner = {
    smallID: () => 1,
    territoryColor: () => ({
      toHex: () => "#123456",
      toRgb: () => ({ r: 18, g: 52, b: 86 }),
    }),
    cosmetics: {},
    displayName: () => "Tunisia",
  };
  const carrier = {
    id: () => 7,
    isActive: () => true,
    isUnderConstruction: () => false,
    owner: () => owner,
    tile: () => 0,
    warshipState: () => ({ state: "patrolling" }),
    health: () => 100,
    maxHealth: () => 100,
  };
  const layer = () => document.querySelector(".sov-carrier-tags")!;
  const frame = () => vi.advanceTimersToNextFrame();

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"],
    });
    onGlobe = false;
    eventBus = new EventBus();
    controller = new CarrierZonesController(
      {
        units: () => [carrier],
        myPlayer: () => owner,
        x: () => 10,
        y: () => 10,
      } as never,
      eventBus,
      {
        scale: 2,
        onGlobe: () => onGlobe,
        worldToScreenCoordinates: () => ({ x: 200, y: 200 }),
      } as never,
      { setZones: () => {} } as never,
    );
    controller.init();
    controller.tick();
    frame();
  });

  afterEach(() => {
    controller.dispose();
    vi.useRealTimers();
  });

  it("names the owner over the ship", () => {
    expect(layer().textContent).toBe("Tunisia");
    expect(layer().classList.contains("hidden")).toBe(false);
  });

  it("leaves the globe alone, and comes back with the flat map", () => {
    onGlobe = true;
    frame();
    expect(layer().classList.contains("hidden")).toBe(true);
    onGlobe = false;
    frame();
    expect(layer().classList.contains("hidden")).toBe(false);
  });

  it("hides with the other view", () => {
    eventBus.emit(new AlternateViewEvent(true));
    frame();
    expect(layer().classList.contains("hidden")).toBe(true);
  });
});
