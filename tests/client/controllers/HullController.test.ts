import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { HullController } from "../../../src/client/controllers/HullController";
import { MouseMoveEvent } from "../../../src/client/InputHandler";
import type { MapRenderer } from "../../../src/client/render/gl";
import type { TransformHandler } from "../../../src/client/TransformHandler";
import type { GameView } from "../../../src/client/view";

describe("the ship under the pointer", () => {
  const ship = (id: number, x: number, y: number, active = true) => ({
    id: () => id,
    isActive: () => active,
    tile: () => y * 1000 + x,
  });
  const ships = [ship(1, 100, 100), ship(2, 104, 100), ship(3, 200, 50, false)];
  const game = {
    units: (...types: UnitType[]) =>
      types.includes(UnitType.Warship) ? ships : [],
    x: (t: number) => t % 1000,
    y: (t: number) => Math.floor(t / 1000),
  } as unknown as GameView;
  let globe = false;
  const transform = {
    scale: 6,
    onGlobe: () => globe,
    screenToWorldCoordinates: (x: number, y: number) => ({ x, y }),
  } as unknown as TransformHandler;
  const setPointedShip = vi.fn();
  const view = { setPointedShip } as unknown as MapRenderer;

  it("is the nearest one, and none on open water or on the globe", () => {
    const bus = new EventBus();
    const hulls = new HullController(game, bus, transform, view);
    const off = hulls.init();
    const at = (x: number, y: number) => {
      bus.emit(new MouseMoveEvent(x, y));
      hulls.tick();
      return setPointedShip.mock.lastCall![0];
    };
    hulls.tick();
    expect(setPointedShip).toHaveBeenLastCalledWith(null);
    expect(at(101, 100)).toBe(1);
    expect(at(103.4, 100)).toBe(2);
    expect(at(150, 100)).toBeNull();
    expect(at(200, 50)).toBeNull();
    globe = true;
    expect(at(101, 100)).toBeNull();
    off();
    hulls.dispose();
    expect(setPointedShip).toHaveBeenLastCalledWith(null);
  });
});
