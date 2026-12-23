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
  ContextMenuEvent,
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
/** On its way to the arrow it may leave the building, this near (px)... */
const NEAR = 40;
/** ...or for this long (ms): the icon hangs far below a large building. */
const LINGERS = 600;
/** The pointer is looked at this often (ms) when the game has no ticks. */
const LOOKS = 100;
/** A level asked for is waited for this long, ticks: then one may ask again. */
const ORDER_TICKS = 20;
/** Where the arrow is: beside the building's own ground, up on its right;
 *  tiles from its middle, and pixels. */
const ASIDE = { tiles: 2.6, px: 15 };
const UP = { tiles: 1.6, px: 4 };
/** Half of the button, and what it leaves free beside the pointer (px): seen
 *  from afar it would come right under it, and take a click meant for the map. */
const HALF = 18;
const FREE = 6;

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
  /** When the pointer was last on that building, or by its arrow. */
  private lastOn = 0;
  /** How much further on its right the arrow stands, to be clear of the pointer (px). */
  private clear = 0;
  /** The level asked for by the last click, not there yet. */
  private ordered: { id: number; level: number; at: number } | null = null;
  private again: ReturnType<typeof setTimeout> | null = null;
  private frame: number | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transformHandler: TransformHandler,
    private readonly view: Standing,
    private readonly ui: UIState,
  ) {}

  init() {
    this.eventBus.on(MouseMoveEvent, ({ x, y }) => {
      this.pointer = { x, y };
      this.lookSoon();
    });
    // A box drawn round no ship at all selects nothing.
    this.eventBus.on(UnitSelectionEvent, (e) => {
      this.selected = e.isSelected && (e.unit !== null || e.units.length > 0);
    });
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.hidden = e.alternateView;
    });
  }

  tick() {
    this.show(this.pointed());
  }

  /** A paused game has no ticks: the pointer is followed all the same. */
  private lookSoon() {
    this.again ??= setTimeout(() => {
      this.again = null;
      this.tick();
      if (this.isWaiting()) this.lookSoon();
    }, LOOKS);
  }

  /** Whether the arrow is about to come or to go, the pointer still. */
  private isWaiting(): boolean {
    const now = performance.now();
    const since = this.building === null ? this.under?.since : this.lastOn;
    return since !== undefined && now - since < LINGERS;
  }

  dispose() {
    if (this.again !== null) clearTimeout(this.again);
    this.again = null;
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
    const { x, y } = this.pointer!;
    const over = document.elementFromPoint(x, y);
    const now = performance.now();
    if (building !== null && over?.closest(".sov-grow-arrow")) {
      this.lastOn = now;
      return this.pays(building) ? building : null;
    }
    if (!over?.closest("#game-input-overlay")) {
      this.under = null;
      return null;
    }
    const at = this.transformHandler.screenToWorldCoordinatesFloat(x, y);
    const id = this.view.buildingAt(at.x, at.y);
    if (id === null) this.under = null;
    else if (this.under?.id !== id) this.under = { id, since: now };
    if (building !== null && (id === building.id() || this.nearArrow())) {
      this.lastOn = now;
    }
    // It stays while the pointer goes to it, over whatever is on the way.
    if (this.under === null || now - this.under.since < RESTS) {
      const stays =
        building !== null && now - this.lastOn < LINGERS && this.pays(building);
      return stays ? building : null;
    }
    const unit = this.game.unit(this.under.id);
    return unit !== undefined && this.pays(unit) ? unit : null;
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

  private nearArrow(): boolean {
    const { building, pointer } = this;
    if (building === null || pointer === null) return false;
    const { x, y } = this.place(building);
    return Math.hypot(x - pointer.x, y - pointer.y) <= NEAR;
  }

  /** Whether the level asked for is still to come. */
  private waits({ id, level }: { id: number; level: number }): boolean {
    const { ordered } = this;
    return (
      ordered !== null &&
      ordered.id === id &&
      ordered.level === level &&
      this.game.ticks() - ordered.at < ORDER_TICKS
    );
  }

  private place(building: UnitView): { x: number; y: number } {
    const tile = building.tile();
    const { scale } = this.transformHandler;
    const { x, y } = this.transformHandler.worldToScreenCoordinates(
      new Cell(this.game.x(tile) + 0.5, this.game.y(tile) + 0.5),
    );
    return {
      x: x + ASIDE.tiles * scale + ASIDE.px + this.clear,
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
      this.lastOn = performance.now();
      this.standClear(building);
      this.button ??= this.makeButton();
      const words = `${translateText("radial_menu.upgrade")} · ${stageName(building.type(), building.level())}`;
      this.button.setAttribute("aria-label", words);
      // Anew, so that it comes in each time.
      this.button.remove();
      // Under the HUD, over the map.
      document.body.prepend(this.button);
    }
    this.button!.disabled = this.waits({
      id: building.id(),
      level: building.level(),
    });
    this.follow();
  }

  private standClear(building: UnitView) {
    this.clear = 0;
    if (this.pointer === null) return;
    const { x, y } = this.place(building);
    const [dx, dy] = [this.pointer.x - x, this.pointer.y - y];
    if (Math.abs(dx) < HALF + FREE && Math.abs(dy) < HALF + FREE) {
      this.clear = dx + HALF + FREE;
    }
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
    // What it hides still has its wheel.
    button.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.eventBus.emit(new ContextMenuEvent(e.clientX, e.clientY));
    });
    return button;
  }

  private grow() {
    const { building, button } = this;
    if (building === null || !this.isFree() || !this.pays(building)) return;
    const [id, level] = [building.id(), building.level()];
    if (this.waits({ id, level })) return;
    this.ordered = { id, level, at: this.game.ticks() };
    button!.disabled = true;
    this.eventBus.emit(
      new SendUpgradeStructureIntentEvent(id, building.type(), 1),
    );
  }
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
