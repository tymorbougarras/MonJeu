/**
 * GrowthTipController — SovNation: one sentence, once a game, says that a city
 * can be enlarged and how. It waits until I own two cities, have the gold and
 * nothing in hand. Whoever has enlarged a building is never told again, in
 * this game or the next ones.
 */

import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import { canGrow } from "../hud/BuildingGrowth";
import { growthPrice } from "../hud/GrowthPrice";
import { Platform } from "../Platform";
import { GoToPositionEvent } from "../TransformHandler";
import { SendUpgradeStructureIntentEvent } from "../Transport";
import { armedOrder, type UIState } from "../UIState";
import { showToast, translateText } from "../Utils";
import type { GameView, UnitView } from "../view";

const KNOWN_KEY = "sovGrowthKnown";
/** Not before: a new country has the free land to take first. */
const FROM_SECONDS = 240;
const MIN_CITIES = 2;
const SHOWN_MS = 9000;

export class GrowthTipController implements Controller {
  private done = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ui: UIState,
  ) {}

  init() {
    // The arrow it speaks of comes under a mouse only.
    this.done = this.isKnown() || Platform.isTouch;
    this.eventBus.on(SendUpgradeStructureIntentEvent, () => this.know());
  }

  getTickIntervalMs() {
    return 2000;
  }

  tick() {
    if (this.done || !this.isTime()) return;
    const city = this.cityToGrow();
    if (city === null) return;
    this.done = true;
    const at = city.tile();
    showToast(translateText("building_stage.tip"), "green", SHOWN_MS, {
      label: translateText("events_display.see_where"),
      run: () =>
        this.eventBus.emit(
          new GoToPositionEvent(this.game.x(at), this.game.y(at)),
        ),
    });
  }

  private isTime(): boolean {
    const { game, ui } = this;
    return (
      game.myPlayer()?.isAlive() === true &&
      game.elapsedGameSeconds() >= FROM_SECONDS &&
      game.config().gameConfig().tutorial !== true &&
      ui.ghostStructure === null &&
      armedOrder(ui) === null &&
      // Another message is up: this one can wait.
      document.querySelector("[data-game-toast]") === null
    );
  }

  /** My first city, once the gold to enlarge it is there. */
  private cityToGrow(): UnitView | null {
    const me = this.game.myPlayer()!;
    const cities = me.units(UnitType.City).filter(canGrow);
    if (cities.length < MIN_CITIES) return null;
    const price = growthPrice(me, cities[0]);
    return price !== null && me.gold() >= price ? cities[0] : null;
  }

  private isKnown(): boolean {
    try {
      return localStorage.getItem(KNOWN_KEY) !== null;
    } catch {
      return false;
    }
  }

  private know() {
    this.done = true;
    try {
      localStorage.setItem(KNOWN_KEY, "1");
    } catch {
      // No storage: it is said again next game.
    }
  }
}
