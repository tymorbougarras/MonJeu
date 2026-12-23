import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { StrikeAimController } from "../../../src/client/controllers/StrikeAimController";
import { MouseMoveEvent } from "../../../src/client/InputHandler";

vi.mock("../../../src/client/hud/MapOrders", async (original) => ({
  ...(await original<object>()),
  aimedTile: (_ctx: unknown, _order: unknown, tile: number) => tile,
  readOrder: () => ({
    refusal: null,
    title: { key: "salvo", params: {} },
    detail: null,
    warning: null,
  }),
}));

describe("StrikeAimController", () => {
  test("over a panel, the order aims at nothing and says nothing", () => {
    const submarine = {
      tile: () => 0,
      isActive: () => true,
      isInCooldown: () => false,
    };
    const me = {
      isAlive: () => true,
      units: (type: UnitType) =>
        type === UnitType.Submarine ? [submarine] : [],
    };
    const game = {
      myPlayer: () => me,
      isValidCoord: () => true,
      ref: () => 5,
      x: (tile: number) => tile,
      y: () => 0,
    };
    const setZones = vi.fn();
    const eventBus = new EventBus();
    const controller = new StrikeAimController(
      game as any,
      eventBus,
      { screenToWorldCoordinates: () => ({ x: 5, y: 0 }) } as any,
      { setZones } as any,
      { strikeArmed: "salvo" } as any,
    );
    controller.init();
    const tag = () => document.querySelector(".sov-aim-tag.is-on");
    const zones = () => setZones.mock.lastCall![1].length;
    try {
      eventBus.emit(new MouseMoveEvent(50, 50));
      controller.tick();
      expect(tag()).not.toBeNull();
      const aimed = zones();

      eventBus.emit(new MouseMoveEvent(10, 50, true));
      expect(tag()).toBeNull();
      // What it reaches stays on the map.
      expect(zones()).toBe(aimed - 1);

      eventBus.emit(new MouseMoveEvent(50, 50));
      expect(tag()).not.toBeNull();
      expect(zones()).toBe(aimed);
    } finally {
      controller.dispose();
    }
  });
});
