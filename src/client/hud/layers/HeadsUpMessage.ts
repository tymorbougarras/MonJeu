import {
  GameMode,
  GameType,
  RankedType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { matchRules } from "@sovnation/engine-api/game/MatchRules";
import type { EventBus } from "@sovnation/shared/EventBus";
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { Controller } from "../../Controller";
import { AIM_WARNING_EVENT } from "../../controllers/AimWarning";
import { AlternateViewEvent } from "../../InputHandler";
import { Platform } from "../../Platform";
import { UserSettings } from "../../UserSettings";
import {
  formatKeyForDisplay,
  type ToastAction,
  translateText,
} from "../../Utils";
import { GameView } from "../../view";
import { choosingStart } from "../StartPlaces";
import { ghostLeave } from "./lib/ghostLeave";
import "../../components/OfIcon";

const COLLUSION_WARNING_CLOSED_KEY = "hasClosedCollusionWarning";

@customElement("heads-up-message")
export class HeadsUpMessage extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus | null = null;

  @state()
  private isVisible = false;

  @state()
  private hasClosedCollusionWarning =
    localStorage.getItem(COLLUSION_WARNING_CLOSED_KEY) !== null;

  @state()
  private isPaused = false;

  @state()
  private isImmunityActive = false;

  @state()
  private isOvertimeNotice = false;
  private isTruceOver = false;
  private truceWasOn = false;
  private truceOverUntil = -1;
  // How long the "truce is over" banner stays up (ticks).
  private static readonly TRUCE_OVER_NOTICE_TICKS = 80;

  // How long the overtime announcement banner stays up after the start minute.
  private static readonly OVERTIME_NOTICE_SECONDS = 8;

  @state()
  private toastMessage: string | import("lit").TemplateResult | null = null;
  @state()
  private toastColor: "green" | "red" = "green";
  /** The study view stays open: how to leave it. */
  @state()
  private studied = false;
  /** My own land under the bomb being aimed (BuildPreviewController). */
  @state()
  private aimWarning: string | null = null;
  private toastAction: ToastAction | null = null;
  /** Counts the messages: the same refusal given twice comes in twice. */
  private toastTurn = 0;
  private toastTimeout: number | null = null;
  private toastPointerId: number | null = null;
  private toastDragStart = { x: 0, y: 0 };
  @state()
  private toastDragOffset = { x: 0, y: 0 };

  private static readonly TOAST_DISMISS_DISTANCE = 80;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener(
      "show-message",
      this.handleShowMessage as EventListener,
    );
    window.addEventListener(
      AIM_WARNING_EVENT,
      this.handleAimWarning as EventListener,
    );
  }

  private handleAimWarning = (event: CustomEvent<string | null>) => {
    this.aimWarning = event.detail;
  };

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener(
      AIM_WARNING_EVENT,
      this.handleAimWarning as EventListener,
    );
    window.removeEventListener(
      "show-message",
      this.handleShowMessage as EventListener,
    );
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
    }
  }

  private dismissToast = () => {
    if (this.toastTimeout !== null) {
      clearTimeout(this.toastTimeout);
      this.toastTimeout = null;
    }
    ghostLeave(this.querySelector(".sov-flash-card"), "toast");
    this.toastPointerId = null;
    this.toastDragOffset = { x: 0, y: 0 };
    this.toastMessage = null;
  };

  private handleShowMessage = (event: CustomEvent) => {
    const { message, duration, color, action } = event.detail ?? {};
    if (
      typeof message === "string" ||
      (message && typeof message.values === "object")
    ) {
      this.toastTurn++;
      this.toastMessage = message;
      this.toastAction = action ?? null;
      this.toastColor = color === "red" ? "red" : "green";
      this.toastPointerId = null;
      this.toastDragOffset = { x: 0, y: 0 };
      this.requestUpdate();
      if (this.toastTimeout !== null) {
        clearTimeout(this.toastTimeout);
      }
      this.toastTimeout = window.setTimeout(
        this.dismissToast,
        typeof duration === "number" ? (duration ?? 2000) : 2000,
      );
    }
  };

  private runToastAction = () => {
    const action = this.toastAction;
    this.dismissToast();
    action?.run();
  };

  private onToastPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || this.toastPointerId !== null) return;
    this.toastPointerId = event.pointerId;
    this.toastDragStart = { x: event.clientX, y: event.clientY };
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  };

  private onToastPointerMove = (event: PointerEvent) => {
    if (event.pointerId !== this.toastPointerId) return;
    this.toastDragOffset = {
      x: event.clientX - this.toastDragStart.x,
      y: event.clientY - this.toastDragStart.y,
    };
  };

  private onToastPointerUp = (event: PointerEvent) => {
    if (event.pointerId !== this.toastPointerId) return;
    const distance = Math.hypot(
      event.clientX - this.toastDragStart.x,
      event.clientY - this.toastDragStart.y,
    );
    if (distance >= HeadsUpMessage.TOAST_DISMISS_DISTANCE) {
      this.dismissToast();
      return;
    }
    this.toastPointerId = null;
    this.toastDragOffset = { x: 0, y: 0 };
  };

  private onToastPointerCancel = (event: PointerEvent) => {
    if (event.pointerId !== this.toastPointerId) return;
    this.toastPointerId = null;
    this.toastDragOffset = { x: 0, y: 0 };
  };

  /** The banner that goes leaves in the direction's way. */
  willUpdate() {
    if (!this.game || this.bannerShown()) return;
    const banner = this.querySelector(".sov-banner");
    if (banner !== null) ghostLeave(banner);
  }

  private bannerShown(): boolean {
    return this.isVisible || this.studied || this.aimWarning !== null;
  }

  init() {
    this.eventBus?.on(AlternateViewEvent, (e) => {
      this.studied = e.alternateView;
    });
    this.isVisible = true;
    this.requestUpdate();
  }

  tick() {
    const updates = this.game.updatesSinceLastTick();
    const pauseUpdates = updates?.[GameUpdateType.GamePaused];
    if (pauseUpdates && pauseUpdates.length > 0) {
      this.isPaused = pauseUpdates[pauseUpdates.length - 1].paused;
    }

    const showImmunityHudDuration = 10 * 10;

    // Counted from the real start, not from the spawn phase's planned length:
    // a solo game leaves that phase when the player has chosen, early or late.
    const truceOn =
      this.game.config().hasExtendedSpawnImmunity() &&
      !this.game.inSpawnPhase() &&
      this.game.isSpawnImmunityActive();
    this.isImmunityActive =
      truceOn && this.game.ticksSinceStart() < showImmunityHudDuration;

    // The truce ending is the moment the game changes: say so for a few
    // seconds, a new player took the silence for safety.
    if (this.truceWasOn && !truceOn && !this.game.inSpawnPhase()) {
      this.truceOverUntil =
        this.game.ticks() + HeadsUpMessage.TRUCE_OVER_NOTICE_TICKS;
    }
    this.truceWasOn = truceOn;
    this.isTruceOver = this.game.ticks() < this.truceOverUntil;

    // Announce overtime in this banner (not the toast, which is a brief
    // notification slot). Window-based rather than a fired-once flag, so a
    // late joiner or replay seek doesn't get a stale announcement long after
    // the start minute.
    const overtime = this.game.config().overtimeConfig();
    const overtimeStart = overtime.startMinutes * 60;
    const elapsed = this.game.elapsedGameSeconds();
    this.isOvertimeNotice =
      overtime.enabled &&
      !this.game.inSpawnPhase() &&
      elapsed >= overtimeStart &&
      elapsed < overtimeStart + HeadsUpMessage.OVERTIME_NOTICE_SECONDS;

    // The onboarding tutorial's own card says where to spawn, and so does
    // the start card of a solo game.
    this.isVisible =
      (this.game.inSpawnPhase() &&
        !choosingStart(this.game) &&
        this.game.config().gameConfig().tutorial !== true) ||
      this.isPaused ||
      this.isImmunityActive ||
      this.isTruceOver ||
      this.isOvertimeNotice;
    this.requestUpdate();
  }

  /** What the banner is about, for its look (styles/da/hud.css). */
  private bannerKind(): string {
    if (this.aimWarning !== null) return "aim";
    if (this.studied) return "study";
    if (this.isPaused) return "paused";
    if (this.isImmunityActive) return "truce";
    if (this.isTruceOver) return "truce-over";
    if (this.isOvertimeNotice) return "overtime";
    return "spawn";
  }

  private bannerIcon():
    | "hourglass"
    | "shield"
    | "sword"
    | "target"
    | "terrain"
    | "warning" {
    switch (this.bannerKind()) {
      case "paused":
        return "hourglass";
      case "truce":
        return "shield";
      case "aim":
        return "warning";
      case "study":
        return "terrain";
      case "truce-over":
      case "overtime":
        return "sword";
      default:
        return "target";
    }
  }

  private getMessage(): string {
    if (this.aimWarning !== null) return this.aimWarning;
    if (this.studied) {
      const code = new UserSettings().keybinds(Platform.isMac).toggleView;
      const key = formatKeyForDisplay(code);
      return translateText("heads_up_message.study_view", { key });
    }
    if (this.isPaused) {
      if (this.game.config().gameConfig().gameType === GameType.Singleplayer) {
        return translateText("heads_up_message.singleplayer_game_paused");
      } else {
        return translateText("heads_up_message.multiplayer_game_paused");
      }
    }
    if (this.isImmunityActive) {
      return translateText("heads_up_message.pvp_immunity_active", {
        seconds: Math.round(this.game.config().spawnImmunityDuration() / 10),
      });
    }
    if (this.isTruceOver) {
      return translateText("heads_up_message.truce_over");
    }
    if (this.isOvertimeNotice) {
      return translateText("overtime.started");
    }
    if (
      this.game.config().isReplay() ||
      this.game.config().isIntentionalSpectator()
    ) {
      return this.game.config().isRandomSpawn()
        ? translateText("heads_up_message.random_spawn_spectator")
        : translateText("heads_up_message.choose_spawn_spectator");
    }
    return this.game.config().isRandomSpawn()
      ? translateText("heads_up_message.random_spawn")
      : translateText("heads_up_message.choose_spawn");
  }

  private onCloseCollusionWarning = (): void => {
    localStorage.setItem(COLLUSION_WARNING_CLOSED_KEY, "true");
    this.hasClosedCollusionWarning = true;
    this.requestUpdate();
  };

  render() {
    return html`
      <div style="pointer-events: none;">
        ${keyed(
          this.toastTurn,
          this.toastMessage
            ? html`
                <div
                  data-game-toast
                  data-game-input-pass-through
                  class="sov-flash pointer-events-auto touch-none select-none cursor-grab active:cursor-grabbing"
                  @pointerdown=${this.onToastPointerDown}
                  @pointermove=${this.onToastPointerMove}
                  @pointerup=${this.onToastPointerUp}
                  @pointercancel=${this.onToastPointerCancel}
                  @contextmenu=${(e: MouseEvent) => e.preventDefault()}
                >
                  <div
                    data-game-toast-content
                    class="sov-flash-card is-${this.toastColor}"
                    style="transform: translate3d(${this.toastDragOffset.x}px, ${
                      this.toastDragOffset.y
                    }px, 0);
                  transition: ${
                      this.toastPointerId === null
                        ? "transform 180ms cubic-bezier(0.4, 0, 0.2, 1)"
                        : "none"
                    };"
                  >
                    <of-icon
                      name=${this.toastColor === "red" ? "warning" : "check"}
                      size="16"
                    ></of-icon>
                    ${
                      typeof this.toastMessage === "string"
                        ? html`<span>${this.toastMessage}</span>`
                        : this.toastMessage
                    }
                    ${
                      this.toastAction === null
                        ? null
                        : html`<button
                            type="button"
                            class="sov-flash-action"
                            @pointerdown=${(e: Event) => e.stopPropagation()}
                            @click=${this.runToastAction}
                          >
                            ${this.toastAction.label}
                          </button>`
                    }
                  </div>
                </div>
              `
            : null,
        )}
        ${
          this.bannerShown()
            ? keyed(
                this.bannerKind(),
                html`
                  <!-- Under the top row of the HUD, in the middle. -->
                  <div
                    class="sov-banner"
                    data-kind=${this.bannerKind()}
                    @contextmenu=${(e: MouseEvent) => e.preventDefault()}
                  >
                    <of-icon name=${this.bannerIcon()} size="16"></of-icon>
                    <span>${this.getMessage()}</span>
                  </div>
                `,
              )
            : null
        }
        ${
          this.game?.inSpawnPhase() &&
          !this.game.config().isReplay() &&
          !this.game.config().isIntentionalSpectator() &&
          matchRules(this.game.config().gameConfig()) !== RankedType.OneVOne &&
          this.game.config().gameConfig().gameMode === GameMode.FFA &&
          this.game.config().gameConfig().gameType === GameType.Public &&
          !this.hasClosedCollusionWarning
            ? html`
                <div
                  class="hud-panel sov-fair"
                  role="note"
                  @contextmenu=${(e: MouseEvent) => e.preventDefault()}
                >
                  <of-icon name="warning" size="18"></of-icon>
                  <p>${translateText("heads_up_message.ffa_collusion")}</p>
                  <button
                    type="button"
                    class="da-btn is-sm"
                    @click=${this.onCloseCollusionWarning}
                  >
                    ${translateText("heads_up_message.dont_show_again")}
                  </button>
                </div>
              `
            : null
        }
      </div>
    `;
  }
}
