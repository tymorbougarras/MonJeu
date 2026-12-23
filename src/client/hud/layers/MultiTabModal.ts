import { GameType } from "@sovnation/engine-api/game/GameTypes";
import { GameEnv } from "@sovnation/shared/configuration/Env";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { ClientEnv } from "src/client/ClientEnv";
import "../../components/ConfirmDialog";
import { Controller } from "../../Controller";
import { MultiTabDetector } from "../../MultiTabDetector";
import { translateText } from "../../Utils";
import { GameView } from "../../view";

/**
 * Online, one tab plays at a time. The other one says so and offers to go on
 * there; it also goes away by itself once the first tab is closed.
 */
@customElement("multi-tab-modal")
export class MultiTabModal extends LitElement implements Controller {
  public game: GameView;

  private detector: MultiTabDetector | null = null;

  @state() private elsewhere = false;

  createRenderRoot() {
    return this;
  }

  tick() {
    // Someone who only watches, or who is out, keeps no other tab waiting.
    const plays =
      !this.game.inSpawnPhase() &&
      this.game.config().gameConfig().gameType !== GameType.Singleplayer &&
      ClientEnv.env() !== GameEnv.Dev &&
      !this.game.config().isReplay() &&
      this.game.myPlayer()?.isAlive() === true;
    if (plays === (this.detector !== null)) return;
    if (!plays) {
      this.stop();
      return;
    }
    this.detector = new MultiTabDetector();
    this.detector.startMonitoring((elsewhere) => (this.elsewhere = elsewhere));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.stop();
  }

  private stop(): void {
    this.detector?.stopMonitoring();
    this.detector = null;
    this.elsewhere = false;
  }

  render() {
    if (!this.elsewhere) return nothing;
    return html`<confirm-dialog
      variant="warning"
      buttons="confirmOnly"
      .heading=${translateText("multi_tab.title")}
      .message=${translateText("multi_tab.elsewhere")}
      .confirmText=${translateText("multi_tab.play_here")}
      @confirm=${() => this.detector?.takeOver()}
    ></confirm-dialog>`;
  }
}
