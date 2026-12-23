import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { playDaLeave } from "./sovnation/Da";
import { sourceUrl } from "./sovnation/SourceLink";
import { translateText } from "./Utils";

/** The waiting screen between "play" and the map (styles/da/home-details.css). */
@customElement("game-starting-modal")
export class GameStartingModal extends LitElement {
  @state()
  isVisible = false;
  /** Still drawn while it goes, but takes no click. */
  @state() private leaving = false;

  createRenderRoot() {
    return this;
  }

  render() {
    if (!this.isVisible && !this.leaving) return nothing;
    const leaving = this.leaving ? "is-leaving" : "";
    return html`
      <div class="sn-starting-veil ${leaving}"></div>
      <div
        class="sn-starting da-panel ${leaving}"
        role="status"
        ?inert=${this.leaving}
      >
        <p class="sn-starting-title da-title">
          ${translateText("game_starting_modal.title")}
        </p>
        <div class="sn-ornament" aria-hidden="true">
          <span></span><i></i><span></span>
        </div>
        <!-- The licence asks for this notice on the loading screen. -->
        <p class="sn-legal">
          ${translateText("main.copyright")} ·
          <a
            href=${sourceUrl("CREDITS.md")}
            target="_blank"
            rel="noopener noreferrer"
            >${translateText("game_starting_modal.credits")}</a
          >
        </p>
        <p class="sn-legal">
          ${translateText("game_starting_modal.code_license")}
        </p>
      </div>
    `;
  }

  show() {
    if (this.leaving) {
      // Asked back while it goes: the same panel stays.
      const panel = this.querySelector(".sn-starting");
      for (const a of panel?.getAnimations?.() ?? []) a.cancel();
    }
    this.leaving = false;
    this.isVisible = true;
  }

  hide() {
    if (!this.isVisible) return;
    this.isVisible = false;
    void this.letLeave();
  }

  private async letLeave(): Promise<void> {
    const panel = this.querySelector(".sn-starting");
    if (panel === null) return;
    this.leaving = true;
    await playDaLeave(panel);
    if (!this.isVisible) this.leaving = false;
  }
}
