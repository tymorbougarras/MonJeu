import { Duos, Quads, Trios } from "@sovnation/engine-api/game/GameTypes";
import { TeamCountConfig } from "@sovnation/engine-api/Schemas";
import {
  HOSTED_LOBBY_AUTO_START_MS,
  MAX_HOSTED_LOBBY_PLAYERS,
  MIN_HOSTED_LOBBY_AUTO_START_MS,
  MIN_HOSTED_LOBBY_PLAYERS,
} from "@sovnation/shared/WireSchemas";
import { html, LitElement, render as litRender, PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { drawerCue } from "../sound/DeskSounds";
import { daLeave, playDaLeave } from "../sovnation/Da";
import "./FluentSlider";
import "./OfIcon";
import { translateText } from "../Utils";

export interface ListLobbyOptions {
  autoStartMs: number;
  // Unset for a scenario lobby: the server seats exactly its nations.
  maxPlayers?: number;
}

const MIN_START_MINUTES = MIN_HOSTED_LOBBY_AUTO_START_MS / 60_000;
const MAX_START_MINUTES = HOSTED_LOBBY_AUTO_START_MS / 60_000;

/**
 * Shown when the host makes a lobby public: picks how long until it starts
 * and the player cap that starts it early. Fires `confirm` with
 * ListLobbyOptions, or `cancel`. Portalled to <body> like confirm-dialog so
 * it isn't clipped by the host modal.
 */
@customElement("list-lobby-dialog")
export class ListLobbyDialog extends LitElement {
  // Players already seated; the cap must leave room for at least one more.
  @property({ type: Number }) currentPlayers = 1;
  // The player limit the host already set, if any: the cap starts there
  // instead of at the maximum, so listing doesn't quietly raise it.
  @property({ attribute: false }) suggestedMaxPlayers: number | undefined;
  // In team modes with preset sizes (Duos/Trios/Quads), the cap must round up
  // to a full team multiple so the server's team alignment won't drop it back
  // down to or below currentPlayers.
  @property({ attribute: false }) playerTeams: TeamCountConfig | undefined;
  // A scenario lobby seats exactly its nations, so the cap is shown, not
  // picked.
  @property({ attribute: false }) scenarioPlayers: number | undefined;

  @state() private startMinutes = MAX_START_MINUTES;
  @state() private maxPlayers = MAX_HOSTED_LOBBY_PLAYERS;

  private portal: HTMLDivElement | null = null;

  protected willUpdate(changed: PropertyValues<this>) {
    if (
      changed.has("suggestedMaxPlayers") &&
      this.suggestedMaxPlayers !== undefined
    ) {
      this.maxPlayers = Math.min(
        MAX_HOSTED_LOBBY_PLAYERS,
        this.suggestedMaxPlayers,
      );
    }
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    this.portal = document.createElement("div");
    document.body.appendChild(this.portal);
    drawerCue("open");
    window.addEventListener("keydown", this.onKeyDown, { capture: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKeyDown, { capture: true });
    if (this.portal) this.clear(this.portal);
    this.portal = null;
    drawerCue("close");
  }

  /** The answer is given at once; what is seen leaves the theme's way. */
  private clear(portal: HTMLElement): void {
    const veil = portal.querySelector<HTMLElement>(".da-ask");
    const card = portal.querySelector<HTMLElement>(".da-ask-card");
    const remove = () => {
      litRender(html``, portal);
      portal.remove();
    };
    if (!veil || !card || daLeave() === null || !card.animate) {
      remove();
      return;
    }
    portal.inert = true;
    veil.dataset.leaving = "";
    veil.style.pointerEvents = "none";
    veil.animate([{ backgroundColor: "transparent" }], {
      duration: 200,
      easing: "ease-out",
      fill: "forwards",
    });
    void playDaLeave(card).finally(remove);
  }

  /** Escape answers "cancel" here, instead of closing the lobby behind. */
  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.handleCancel();
  };

  render() {
    if (this.portal) {
      litRender(this.renderOverlay(), this.portal);
    }
    return html``;
  }

  private minPlayers(): number {
    const size =
      this.playerTeams === Duos
        ? 2
        : this.playerTeams === Trios
          ? 3
          : this.playerTeams === Quads
            ? 4
            : 1;
    const baseMin = Math.max(MIN_HOSTED_LOBBY_PLAYERS, this.currentPlayers + 1);
    const min = size > 1 ? Math.ceil(baseMin / size) * size : baseMin;
    return Math.min(MAX_HOSTED_LOBBY_PLAYERS, min);
  }

  private renderOverlay() {
    const minPlayers = this.minPlayers();
    const maxPlayers = Math.max(this.maxPlayers, minPlayers);
    return html`
      <div
        class="da-ask"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) this.handleCancel();
        }}
      >
        <div
          class="da-panel da-ask-card is-wide"
          role="dialog"
          aria-modal="true"
          aria-labelledby="list-lobby-title"
        >
          <span class="da-ask-mark" aria-hidden="true">
            <of-icon name="globe" size="20"></of-icon>
          </span>
          <div class="da-ask-words">
            <h2 id="list-lobby-title" class="da-title da-ask-title">
              ${translateText("host_modal.list_lobby_title")}
            </h2>
            <p class="da-ask-text">
              ${translateText("host_modal.list_lobby_body")}
            </p>
          </div>
          <div class="col-span-full flex flex-col gap-5">
            <fluent-slider
              .min=${MIN_START_MINUTES}
              .max=${MAX_START_MINUTES}
              .step=${1}
              .value=${this.startMinutes}
              labelKey="host_modal.list_lobby_start_minutes"
              @value-changed=${(e: CustomEvent<{ value: number }>) =>
                (this.startMinutes = e.detail.value)}
            ></fluent-slider>
            ${
              this.scenarioPlayers !== undefined
                ? html`<p class="da-ask-text">
                    ${translateText("host_modal.list_lobby_scenario_players", {
                      count: this.scenarioPlayers,
                    })}
                  </p>`
                : html`<fluent-slider
                    .min=${minPlayers}
                    .max=${MAX_HOSTED_LOBBY_PLAYERS}
                    .step=${1}
                    .value=${maxPlayers}
                    labelKey="host_modal.list_lobby_max_players"
                    @value-changed=${(e: CustomEvent<{ value: number }>) =>
                      (this.maxPlayers = e.detail.value)}
                  ></fluent-slider>`
            }
          </div>
          <div class="da-ask-btns">
            <button
              type="button"
              class="da-btn"
              @click=${() => this.handleCancel()}
            >
              ${translateText("common.cancel")}
            </button>
            <button
              type="button"
              class="da-btn is-pri"
              data-sound="confirm"
              @click=${() =>
                this.handleConfirm(
                  this.scenarioPlayers !== undefined ? undefined : maxPlayers,
                )}
            >
              ${translateText("host_modal.list_lobby_confirm")}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private handleConfirm(maxPlayers: number | undefined) {
    this.dispatchEvent(
      new CustomEvent<ListLobbyOptions>("confirm", {
        detail: {
          autoStartMs: this.startMinutes * 60_000,
          maxPlayers,
        },
      }),
    );
  }

  private handleCancel() {
    this.dispatchEvent(new CustomEvent("cancel"));
  }
}
