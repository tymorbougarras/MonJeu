/**
 * GrowthArrowController — SovNation: over a building of mine that I can pay to
 * enlarge, a small golden arrow; a click on it makes it one level larger. It
 * only comes when the pointer rests on the building, never moves nor blinks,
 * and says nothing: the corner card gives the price. Nothing shows while an
 * order, a building or a ship is in hand, nor when the gold is short.
 */

import { Cell } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { canGrow, stageName } from "../hud/BuildingGrowth";
import { growthPrice } from "../hud/GrowthPrice";
import { upgradeRefusal } from "../hud/Refusal";
import {
  AlternateViewEvent,
  MouseMoveEvent,
  UnitSelectionEvent,
} from "../InputHandler";
import type { TransformHandler } from "../TransformHandler";
import { SendUpgradeStructureIntentEvent } from "../Transport";
import { armedOrder, type UIState } from "../UIState";
import { translateText } from "../Utils";
import type { GameView, UnitView } from "../view";

/** The pointer has to rest on the building this long (ms): crossing the map
 *  lights nothing. */
const RESTS = 200;
/** On its way to the arrow it may leave the building, this near (px). */
const NEAR = 40;
/** Where the arrow is: beside the building's own ground, up on its right;
 *  tiles from its middle, and pixels. */
const ASIDE = { tiles: 2.6, px: 15 };
const UP = { tiles: 1.6, px: 4 };

/** The arrow, a character a pixel: line, gold, light, shade. */
const ARROW = [
  "....###....",
  "...#loo#...",
  "..#looos#..",
  ".#looooos#.",
  "#looooooos#",
  "####loo####",
  "...#los#...",
  "...#los#...",
  "...#los#...",
  "...#####...",
];
const INK: Readonly<Record<string, string>> = {
  "#": "#3a1d12",
  o: "#f2c64e",
  l: "#ffeeb0",
  s: "#c08423",
};

/** What draws in the map's own pixels. */
export interface Standing {
  buildingAt(x: number, y: number): number | null;
}

export class GrowthArrowController implements Controller {
  private pointer: { x: number; y: number } | null = null;
  private under: { id: number; since: number } | null = null;
  private selected = false;
  private hidden = false;
  private button: HTMLButtonElement | null = null;
  private building: UnitView | null = null;
  private frame: number | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: Standing,
    private readonly ui: UIState,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, ({ x, y }) => (this.pointer = { x, y }));
    this.eventBus.on(UnitSelectionEvent, (e) => (this.selected = e.isSelected));
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.hidden = e.alternateView;
    });
  }

  tick() {
    this.show(this.pointed());
  }

  dispose() {
    this.show(null);
    this.button?.remove();
    this.button = null;
  }

  /** The building to enlarge, once the pointer has rested on it. */
  private pointed(): UnitView | null {
    const { building } = this;
    if (!this.isFree()) {
      this.under = null;
      return null;
    }
    if (building !== null && this.nearArrow()) {
      return this.pays(building) ? building : null;
    }
    const { x, y } = this.pointer!;
    if (!onMap(x, y)) {
      this.under = null;
      return null;
    }
    const at = this.transformHandler.screenToWorldCoordinatesFloat(x, y);
    const id = this.view.buildingAt(at.x, at.y);
    if (id === null) {
      this.under = null;
      return null;
    }
    const now = performance.now();
    if (this.under?.id !== id) this.under = { id, since: now };
    const unit = this.game.unit(id);
    if (unit === undefined || !this.pays(unit)) return null;
    return unit === building || now - this.under.since >= RESTS ? unit : null;
  }

  /** Whether the pointer has nothing else to do. */
  private isFree(): boolean {
    const { ui } = this;
    return (
      this.pointer !== null &&
      !this.hidden &&
      !this.selected &&
      ui.ghostStructure === null &&
      armedOrder(ui) === null &&
      !ui.armyHold &&
      !ui.mapTool &&
      !this.transformHandler.onGlobe() &&
      this.game.myPlayer()?.isAlive() === true
    );
  }

  /** Mine, able to grow, and the gold is there. */
  private pays(unit: UnitView): boolean {
    const me = this.game.myPlayer();
    if (me === null || !unit.isActive() || unit.owner() !== me) return false;
    if (!canGrow(unit)) return false;
    const price = growthPrice(me, unit);
    return (
      price !== null && upgradeRefusal(this.game, me, unit, price) === null
    );
  }

  /** On the arrow, or on its way there: nothing of the HUD between. */
  private nearArrow(): boolean {
    const { building, pointer } = this;
    if (building === null || pointer === null) return false;
    const { x, y } = this.place(building);
    const far = Math.hypot(x - pointer.x, y - pointer.y);
    return far <= NEAR && onMap(pointer.x, pointer.y);
  }

  private place(building: UnitView): { x: number; y: number } {
    const tile = building.tile();
    const { scale } = this.transformHandler;
    const { x, y } = this.transformHandler.worldToScreenCoordinates(
      new Cell(this.game.x(tile) + 0.5, this.game.y(tile) + 0.5),
    );
    return {
      x: x + ASIDE.tiles * scale + ASIDE.px,
      y: y - UP.tiles * scale - UP.px,
    };
  }

  private show(building: UnitView | null) {
    if (building === null) {
      this.building = null;
      if (this.frame !== null) cancelAnimationFrame(this.frame);
      this.frame = null;
      this.button?.remove();
      return;
    }
    if (building !== this.building) {
      this.building = building;
      this.button ??= this.makeButton();
      const words = `${translateText("radial_menu.upgrade")} · ${stageName(building.type(), building.level())}`;
      this.button.setAttribute("aria-label", words);
      // Anew, so that it comes in each time.
      this.button.remove();
      // Under the HUD, over the map.
      document.body.prepend(this.button);
    }
    this.follow();
  }

  private readonly follow = () => {
    if (this.building === null || this.button === null) return;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.follow);
    const { x, y } = this.place(this.building);
    this.button.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
  };

  private makeButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "sov-grow-arrow";
    button.tabIndex = -1;
    button.innerHTML = arrowPicture();
    button.addEventListener("click", () => this.grow());
    button.addEventListener("contextmenu", (e) => e.preventDefault());
    return button;
  }

  private grow() {
    const { building } = this;
    if (building === null || !this.pays(building)) return;
    this.eventBus.emit(
      new SendUpgradeStructureIntentEvent(building.id(), building.type(), 1),
    );
  }
}

/** Whether the pointer is on the map, or on the arrow, and not on a panel, a
 *  menu or the wheel. */
function onMap(x: number, y: number): boolean {
  const over = document.elementFromPoint(x, y);
  return !!over?.closest("#game-input-overlay, .sov-grow-arrow");
}

function arrowPicture(): string {
  const dots = ARROW.flatMap((row, y) =>
    [...row].map((ink, x) =>
      ink === "."
        ? ""
        : `<rect x="${x}" y="${y}" width="1" height="1" fill="${INK[ink]}"/>`,
    ),
  );
  return `<svg viewBox="0 0 11 10" shape-rendering="crispEdges" aria-hidden="true">${dots.join("")}</svg>`;
}
