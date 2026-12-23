import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { Controller } from "../../Controller";
import { ReplaySpeedChangeEvent } from "../../InputHandler";
import { drawerCue } from "../../sound/DeskSounds";
import {
  defaultReplaySpeedMultiplier,
  ReplaySpeedMultiplier,
} from "../../utilities/ReplaySpeedMultiplier";
import { renderDecimal, translateText } from "../../Utils";
import { GameView } from "../../view";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";
import { PageClass } from "../PageClass";
import { ghostLeave } from "./lib/ghostLeave";

export class ShowReplayPanelEvent {
  constructor(
    public visible: boolean = true,
    public isSingleplayer: boolean = false,
  ) {}
}

@customElement("replay-panel")
export class ReplayPanel extends LitElement implements Controller {
  /** The right column moves down for it. */
  readonly pageClass = new PageClass(this, "with-speed", () => this.visible);

  public game: GameView;
  public eventBus: EventBus;

  @property({ type: Boolean })
  visible: boolean = false;

  @state()
  private _replaySpeedMultiplier: number = defaultReplaySpeedMultiplier;

  @property({ type: Boolean })
  isSingleplayer = false;

  createRenderRoot() {
    return this; // Enable Tailwind CSS
  }

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKeyDown);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKeyDown);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.visible || e.key !== "Escape") return;
    this.eventBus?.emit(new ShowReplayPanelEvent(false, this.isSingleplayer));
  };

  init() {
    if (this.eventBus) {
      this.eventBus.on(ShowReplayPanelEvent, (event: ShowReplayPanelEvent) => {
        if (this.visible && !event.visible) {
          ghostLeave(this.querySelector(".sov-speed"));
        }
        if (event.visible !== this.visible) {
          drawerCue(event.visible ? "open" : "close");
        }
        this.visible = event.visible;
        this.isSingleplayer = event.isSingleplayer;
        if (event.visible) this.eventBus.emit(new PanelOpenedEvent("speed"));
      });
      foldForOthers(this.eventBus, "speed", () => {
        if (!this.visible) return;
        this.eventBus.emit(
          new ShowReplayPanelEvent(false, this.isSingleplayer),
        );
      });
      this.eventBus.on(
        ReplaySpeedChangeEvent,
        (event: ReplaySpeedChangeEvent) => {
          this._replaySpeedMultiplier = event.replaySpeedMultiplier;
          this.requestUpdate();
        },
      );
    }
  }

  getTickIntervalMs() {
    return 1000;
  }

  tick() {
    if (!this.visible) return;
    this.requestUpdate();
  }

  onReplaySpeedChange(value: ReplaySpeedMultiplier) {
    this._replaySpeedMultiplier = value;
    this.eventBus?.emit(new ReplaySpeedChangeEvent(value));
  }

  render() {
    if (!this.visible) return html``;

    return html`
      <div
        class="hud-panel sov-speed"
        role="group"
        aria-labelledby="sov-speed-title"
        @contextmenu=${(e: Event) => e.preventDefault()}
      >
        <span id="sov-speed-title" class="da-lab" translate="no">
          ${
            this.game?.config()?.isReplay()
              ? translateText("replay_panel.replay_speed")
              : translateText("replay_panel.game_speed")
          }
        </span>
        <div class="sov-speed-steps">
          ${this.renderSpeedButton(
            ReplaySpeedMultiplier.slow,
            `×${renderDecimal(0.5, 1)}`,
          )}
          ${this.renderSpeedButton(ReplaySpeedMultiplier.normal, "×1")}
          ${this.renderSpeedButton(ReplaySpeedMultiplier.fast, "×2")}
          ${this.renderSpeedButton(
            ReplaySpeedMultiplier.fastest,
            translateText("replay_panel.fastest_game_speed"),
          )}
        </div>
      </div>
    `;
  }

  private renderSpeedButton(value: ReplaySpeedMultiplier, label: string) {
    return html`
      <button
        type="button"
        class="sov-speed-btn"
        aria-pressed=${this._replaySpeedMultiplier === value}
        @click=${() => this.onReplaySpeedChange(value)}
      >
        ${label}
      </button>
    `;
  }
}
