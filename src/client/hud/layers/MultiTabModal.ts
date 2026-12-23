import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameEnv } from "@sovnation/shared/configuration/Env";
import { LitElement, html } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ClientEnv } from "src/client/ClientEnv";
import { Controller } from "../../Controller";
import { MultiTabDetector } from "../../MultiTabDetector";
import { translateText } from "../../Utils";
import { GameView } from "../../view";
import { ghostLeave, veilLeave } from "./lib/ghostLeave";

@customElement("multi-tab-modal")
export class MultiTabModal extends LitElement implements Controller {
  public game: GameView;

  private detector: MultiTabDetector;

  @property({ type: Number }) duration: number = 5000;
  @state() private countdown: number = 5;
  @state() private isVisible: boolean = false;
  @state() private fakeIp: string = "";
  @state() private deviceFingerprint: string = "";
  @state() private reported: boolean = true;

  private intervalId?: number;

  // Disable shadow DOM to allow Tailwind classes to work
  createRenderRoot() {
    return this;
  }

  tick() {
    if (
      this.game.inSpawnPhase() ||
      this.game.config().gameConfig().gameType === GameType.Singleplayer ||
      ClientEnv.env() === GameEnv.Dev ||
      this.game.config().isReplay()
    ) {
      return;
    }
    if (!this.detector) {
      this.detector = new MultiTabDetector();
      this.detector.startMonitoring((duration: number) => {
        this.show(duration);
      });
    }
  }

  init() {
    this.fakeIp = this.generateFakeIp();
    this.deviceFingerprint = this.generateDeviceFingerprint();
    this.reported = true;
  }

  // Generate fake IP in format xxx.xxx.xxx.xxx
  private generateFakeIp(): string {
    return Array.from({ length: 4 }, () =>
      Math.floor(Math.random() * 255),
    ).join(".");
  }

  // Generate fake device fingerprint (32 character hex)
  private generateDeviceFingerprint(): string {
    return Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 16).toString(16),
    ).join("");
  }

  // Show the modal with penalty information
  public show(duration: number): void {
    if (!this.game.myPlayer()?.isAlive()) {
      return;
    }
    this.duration = duration;
    this.countdown = Math.ceil(duration / 1000);
    this.isVisible = true;

    // Shown again while it counts: one countdown at a time.
    window.clearInterval(this.intervalId);
    // Start countdown timer
    this.intervalId = window.setInterval(() => {
      this.countdown--;

      if (this.countdown <= 0) {
        this.hide();
      }
    }, 1000);

    this.requestUpdate();
  }

  // Hide the modal
  public hide(): void {
    ghostLeave(this.querySelector(".tab-card"));
    veilLeave(this.querySelector(".tab-veil"));
    this.isVisible = false;

    if (this.intervalId) {
      window.clearInterval(this.intervalId);
      this.intervalId = undefined;
    }

    // Dispatch event when modal is closed
    this.dispatchEvent(
      new CustomEvent("penalty-complete", {
        bubbles: true,
        composed: true,
      }),
    );

    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this.intervalId) {
      window.clearInterval(this.intervalId);
    }
  }

  render() {
    if (!this.isVisible) {
      return html``;
    }

    return html`
      <div class="tab-veil">
        <div
          class="tab-card da-panel"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="tab-title"
          aria-describedby="tab-why"
        >
          <div class="tab-head">
            <h2 id="tab-title" class="tab-title da-title">
              ${translateText("multi_tab.warning")}
            </h2>
            <div class="tab-rec">${translateText("multi_tab.recording")}</div>
          </div>

          <p id="tab-why">${translateText("multi_tab.detected")}</p>

          <dl class="tab-data">
            ${this.renderFact("multi_tab.ip", this.fakeIp)}
            ${this.renderFact(
              "multi_tab.device_fingerprint",
              this.deviceFingerprint,
            )}
            ${this.renderFact(
              "multi_tab.reported",
              translateText(
                this.reported
                  ? "multi_tab.value_true"
                  : "multi_tab.value_false",
              ),
            )}
          </dl>

          <p>
            ${translateText("multi_tab.please_wait")}
            <span class="tab-count da-num">${this.countdown}</span>
            ${translateText("multi_tab.seconds")}
          </p>

          <div class="tab-bar" aria-hidden="true">
            <i
              style="transform: scaleX(${
                this.countdown / (this.duration / 1000)
              })"
            ></i>
          </div>

          <p class="tab-small">${translateText("multi_tab.explanation")}</p>
          <p class="tab-small tab-threat">
            ${translateText("multi_tab.repeat")}
          </p>
        </div>
      </div>
    `;
  }

  private renderFact(label: string, value: string) {
    return html`<div>
      <dt>${translateText(label)}</dt>
      <dd>${value}</dd>
    </div>`;
  }
}
