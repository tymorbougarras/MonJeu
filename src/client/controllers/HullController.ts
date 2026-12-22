import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { MouseMoveEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { TransformHandler } from "../TransformHandler";
import type { GameView } from "../view";

/** The pointer is on a ship within this many screen pixels. */
const ON_IT = 18;

/**
 * HullController: how much is left of a ship is told when the pointer is on
 * it, never over a whole fleet. A hurt ship shows it by itself (scorched,
 * holed, smoking); this gives the exact measure, and its rank.
 */
export class HullController implements Controller {
  private pointer: { x: number; y: number } | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: MapRenderer,
  ) {}

  init() {
    const moved = (e: MouseMoveEvent) => {
      this.pointer = { x: e.x, y: e.y };
    };
    this.eventBus.on(MouseMoveEvent, moved);
    return () => this.eventBus.off(MouseMoveEvent, moved);
  }

  tick() {
    this.view.setPointedShip(this.pointed());
  }

  dispose() {
    this.view.setPointedShip(null);
  }

  private pointed(): number | null {
    if (this.pointer === null || this.transformHandler.onGlobe()) return null;
    const { x, y } = this.pointer;
    const at = this.transformHandler.screenToWorldCoordinates(x, y);
    let best: number | null = null;
    let near = Math.max(2, ON_IT / Math.max(this.transformHandler.scale, 1e-3));
    for (const u of this.game.units(
      UnitType.Warship,
      UnitType.AircraftCarrier,
      UnitType.Submarine,
    )) {
      if (!u.isActive()) continue;
      const tile = u.tile();
      const d = Math.hypot(this.game.x(tile) - at.x, this.game.y(tile) - at.y);
      if (d >= near) continue;
      near = d;
      best = u.id();
    }
    return best;
  }
}
