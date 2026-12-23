import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { actionButton } from "../../components/ui/ActionButton";
import { showInGameConfirm } from "../../InGameModal";
import { SendKickPlayerIntentEvent } from "../../LobbyEvents";
import { translateText } from "../../Utils";
import { PlayerView } from "../../view";
import { HUD_ICON_BUTTON } from "../HudModal";

@customElement("player-moderation-modal")
export class PlayerModerationModal extends LitElement {
  @property({ attribute: false }) eventBus: EventBus | null = null;
  @property({ attribute: false }) myPlayer: PlayerView | null = null;
  @property({ attribute: false }) target: PlayerView | null = null;

  @property({ type: Boolean }) open: boolean = false;
  @property({ type: Boolean }) alreadyKicked: boolean = false;
  @property({ type: Boolean }) isAdmin: boolean = false;

  createRenderRoot() {
    return this;
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      queueMicrotask(() =>
        (this.querySelector('[role="dialog"]') as HTMLElement | null)?.focus(),
      );
    }
  }

  private closeModal() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  private handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      // This window only: the country's sheet under it stays.
      e.stopPropagation();
      this.closeModal();
    }
  };

  private canKick(my: PlayerView, other: PlayerView): boolean {
    return (
      (my.isLobbyCreator() || this.isAdmin) &&
      other !== my &&
      other.type() === PlayerType.Human &&
      !!other.clientID()
    );
  }

  private handleKickClick = async (e: MouseEvent) => {
    e.stopPropagation();

    const my = this.myPlayer;
    const other = this.target;
    const eventBus = this.eventBus;

    if (!my || !other) return;
    if (!this.canKick(my, other) || this.alreadyKicked) return;
    if (!eventBus) return;

    const targetClientID = other.clientID();
    if (!targetClientID || targetClientID.length === 0) return;

    const confirmed = await showInGameConfirm(
      translateText("player_panel.kick_confirm", { name: other.displayName() }),
    );
    if (!confirmed) return;

    eventBus.emit(new SendKickPlayerIntentEvent(targetClientID));
    this.dispatchEvent(
      new CustomEvent("kicked", { detail: { playerId: String(other.id()) } }),
    );
    this.closeModal();
  };

  render() {
    if (!this.open) return html``;

    const my = this.myPlayer;
    const other = this.target;
    if (!my || !other) return html``;

    const canKick = this.canKick(my, other);
    const alreadyKicked = this.alreadyKicked;

    const moderationTitle = translateText("player_panel.moderation");
    const kickTitle = alreadyKicked
      ? translateText("player_panel.kicked")
      : translateText("player_panel.kick");

    return html`
      <div class="sov-sub">
        <div class="sov-sub-veil" @click=${() => this.closeModal()}></div>

        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="moderation-title"
          class="hud-modal sov-sub-card"
          tabindex="0"
          @keydown=${this.handleKeydown}
        >
          <div @click=${(e: MouseEvent) => e.stopPropagation()}>
            <div class="mb-3 flex items-center justify-between relative">
              <div class="flex items-center gap-2">
                <of-icon name="shield" size="16"></of-icon>
                <h2 id="moderation-title" class="da-title sov-sub-title">
                  ${moderationTitle}
                </h2>
              </div>

              <button
                type="button"
                @click=${() => this.closeModal()}
                class=${HUD_ICON_BUTTON}
                aria-label=${translateText("common.close")}
                title=${translateText("common.close")}
              >
                <of-icon name="close" size="16"></of-icon>
              </button>
            </div>

            <div
              class="mb-4 rounded-xl border border-white/10 bg-white/5 px-3 py-2"
            >
              <div
                class="text-sm font-semibold text-zinc-100 truncate"
                title=${other.displayName()}
              >
                ${other.displayName()}
              </div>
            </div>

            <div class="grid auto-cols-fr grid-flow-col gap-1">
              ${actionButton({
                onClick: this.handleKickClick,
                icon: "exit",
                title: kickTitle,
                label: kickTitle,
                type: "red",
                disabled: alreadyKicked || !canKick,
              })}
            </div>
          </div>
        </div>
      </div>
    `;
  }
}
