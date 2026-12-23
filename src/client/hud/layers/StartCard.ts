import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { EventBus } from "@sovnation/shared/EventBus";
import { countryOfFlag } from "@sovnation/shared/SovCountry";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { Controller } from "../../Controller";
import { nationOfFlag, playerNameOfNation } from "../../sovnation/NationNames";
import { SendSpawnIntentEvent } from "../../Transport";
import { showToast, textDirection, translateText } from "../../Utils";
import { GameView } from "../../view";
import {
  START_PLACES,
  StartPlaceId,
  bestStart,
  choosingStart,
  homeStart,
  nationSpots,
} from "../StartPlaces";
import { ghostLeave } from "./lib/ghostLeave";

/**
 * SovNation: the first screen of a solo or private game. "Where to start?" in one
 * click: the country the player chose, or three places from roomy to
 * crowded. Clicking the map still works, and the card says so.
 */
@customElement("start-card")
export class StartCard extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;

  @state() private open = false;
  /** A start was sent; the game answers a few ticks later. */
  @state() private sent = false;
  /** The place just picked: it stays lit until the game answers. */
  @state() private picked: string | null = null;
  /** The flag of the country the player plays as, if any. */
  private country: string | undefined;

  createRenderRoot() {
    return this;
  }

  tick() {
    const open = choosingStart(this.game);
    if (open && !this.open) {
      this.sent = false;
      this.country = countryOfFlag(this.game.myPlayer()?.cosmetics?.flag);
    }
    if (open === this.open) return;
    // Placed: the card goes with the start it gave.
    if (!open) ghostLeave(this.querySelector(".sov-start"));
    this.open = open;
    this.classList.toggle("hidden", !open);
  }

  private start(tile: TileRef | null, place: string) {
    if (this.sent) return;
    if (tile === null) {
      showToast(translateText("start_card.no_room"), "red", 2600);
      return;
    }
    this.sent = true;
    this.picked = place;
    this.eventBus.emit(new SendSpawnIntentEvent(tile));
    // Refused (someone took the ground meanwhile): the buttons come back.
    setTimeout(() => {
      this.sent = false;
      this.picked = null;
    }, 1500);
  }

  private startAt(id: StartPlaceId) {
    const place = START_PLACES.find((p) => p.id === id)!;
    this.start(
      bestStart(this.game, place.around, nationSpots(this.country)),
      id,
    );
  }

  render() {
    if (!this.open) return nothing;
    const home = this.country === undefined ? null : nationOfFlag(this.country);
    return html`
      <div
        dir=${textDirection()}
        class="hud-panel sov-guide sov-start pointer-events-auto"
        @contextmenu=${(e: MouseEvent) => e.preventDefault()}
      >
        <p class="sov-start-title">${translateText("start_card.title")}</p>
        ${home === null ? this.renderPlaces() : this.renderHome(home)}
        <p class="sov-guide-note">${translateText("start_card.or_click")}</p>
      </div>
    `;
  }

  private renderHome(home: { coordinates: number[] }) {
    const [x, y] = home.coordinates;
    return html`<button
      class="sov-guide-btn is-main sov-start-home ${this.picked === "home" ? "is-picked" : ""}"
      ?disabled=${this.sent}
      @click=${() => this.start(homeStart(this.game, { x, y }), "home")}
    >
      ${translateText("start_card.home", {
        country: playerNameOfNation(this.country) ?? "",
      })}
    </button>`;
  }

  private renderPlaces() {
    return html`<div class="sov-start-places">
      ${START_PLACES.map(
        ({ id }) =>
          html`<button
            class="sov-start-place ${this.picked === id ? "is-picked" : ""}"
            data-place=${id}
            ?disabled=${this.sent}
            @click=${() => this.startAt(id)}
          >
            <b>${translateText(`start_card.${id}`)}</b>
            <span>${translateText(`start_card.${id}_why`)}</span>
          </button>`,
      )}
    </div>`;
  }
}
