/**
 * FamousShipController — SovNation: the ship the player asks about, pointed at
 * or selected alone, shows what it did: a mark on its deck for each ship it
 * sank and, once it has earned one, its name. Nothing of it stays on the map.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { reachOf } from "../hud/PointedAt";
import {
  AlternateViewEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import type { FamousShip } from "../render/types";
import type { Chronicler } from "../story/Chronicler";
import { chroniclerOf } from "../story/Recorder";
import { shipLabel } from "../story/ShipNames";
import { onTheMap, storyLang } from "../story/Words";
import type { TransformHandler } from "../TransformHandler";
import type { GameView, UnitView } from "../view";

const OF_WAR = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;
/** The pointer has to stay on a ship this long (ms), as for its zone
 *  (ReachController). */
const STAYS = 160;

export class FamousShipController implements Controller {
  private chronicler: Chronicler | undefined;
  private pointer: { x: number; y: number } | null = null;
  private under: { id: number; since: number } | null = null;
  private selected: UnitView | null = null;
  private hidden = false;
  private shown = "";
  private again: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transform: TransformHandler,
    private readonly view: Pick<MapRenderer, "setFamousShip">,
  ) {}

  init(): void {
    this.chronicler = chroniclerOf(this.game);
    this.eventBus.on(MouseMoveEvent, this.onMove);
    this.eventBus.on(UnitSelectionEvent, this.onSelected);
    this.eventBus.on(AlternateViewEvent, this.onAlternate);
  }

  dispose(): void {
    this.eventBus.off(MouseMoveEvent, this.onMove);
    this.eventBus.off(UnitSelectionEvent, this.onSelected);
    this.eventBus.off(AlternateViewEvent, this.onAlternate);
    if (this.again !== null) clearTimeout(this.again);
    this.again = null;
    this.show(null);
  }

  private onMove = (e: MouseMoveEvent): void => {
    this.pointer = { x: e.x, y: e.y };
    this.lookSoon();
  };

  /** A paused game has no ticks: the pointer is followed all the same. */
  private lookSoon(): void {
    this.again ??= setTimeout(() => {
      this.again = null;
      this.tick();
      const { under } = this;
      if (under !== null && performance.now() - under.since < STAYS) {
        this.lookSoon();
      }
    }, STAYS / 2);
  }

  private onSelected = (e: UnitSelectionEvent): void => {
    const units = e.unit === null ? e.units : [e.unit];
    this.selected = e.isSelected && units.length === 1 ? units[0] : null;
  };

  private onAlternate = (e: AlternateViewEvent): void => {
    this.hidden = e.alternateView;
  };

  tick(): void {
    if (this.chronicler === undefined) return;
    if (this.hidden || this.transform.onGlobe()) {
      this.show(null);
      return;
    }
    const asked = this.pointed() ?? this.selected;
    this.show(asked === null ? null : this.boardOf(asked));
  }

  /** What there is to show of a ship: nothing, for most. */
  private boardOf(ship: UnitView): FamousShip | null {
    if (!ship.isActive()) return null;
    const hero = this.chronicler?.hero(ship.id());
    if (hero === undefined) return null;
    return {
      unit: ship.id(),
      unitType: ship.type(),
      sunk: hero.sunk,
      boats: hero.transports,
      name:
        hero.name === null ? null : onTheMap(shipLabel(hero.name, storyLang())),
      mine: ship.owner() === this.game.myPlayer(),
    };
  }

  private show(ship: FamousShip | null): void {
    const key = ship === null ? "" : JSON.stringify(ship);
    if (key === this.shown) return;
    this.shown = key;
    this.view.setFamousShip(ship);
  }

  private pointed(): UnitView | null {
    const ship = this.underPointer();
    if (ship === null) {
      this.under = null;
      return null;
    }
    const now = performance.now();
    if (this.under?.id !== ship.id()) {
      this.under = { id: ship.id(), since: now };
    }
    return now - this.under.since >= STAYS ? ship : null;
  }

  private underPointer(): UnitView | null {
    if (this.pointer === null) return null;
    const { game, transform } = this;
    const at = transform.screenToWorldCoordinates(
      this.pointer.x,
      this.pointer.y,
    );
    if (!game.isValidCoord(at.x, at.y)) return null;
    let best: UnitView | null = null;
    let near = Infinity;
    for (const type of OF_WAR) {
      const reach = reachOf(type, transform.scale);
      for (const u of game.units(type)) {
        const tile = u.tile();
        const d = Math.hypot(game.x(tile) - at.x, game.y(tile) - at.y);
        if (d >= Math.min(near, reach) || this.isSecret(u)) continue;
        near = d;
        best = u;
      }
    }
    return best;
  }

  /** An enemy submarine under water: nobody knows it is there. */
  private isSecret(u: UnitView): boolean {
    if (u.type() !== UnitType.Submarine || u.targetable()) return false;
    const me = this.game.myPlayer();
    return me === null || (u.owner() !== me && !me.isFriendly(u.owner()));
  }
}
