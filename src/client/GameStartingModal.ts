import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { sourceUrl } from "./sovnation/SourceLink";
import { translateText } from "./Utils";

@customElement("game-starting-modal")
export class GameStartingModal extends LitElement {
  @state()
  isVisible = false;

  createRenderRoot() {
    return this;
  }

  render() {
    const isVisible = this.isVisible;
    return html`
      <div
        class="fixed inset-0 bg-black/30 backdrop-blur-[4px] z-[9998] transition-all duration-150 ${
          isVisible ? "opacity-100 visible" : "opacity-0 invisible"
        }"
      ></div>
      <div
        class="sn-starting fixed top-1/2 left-1/2 bg-surface p-8 z-[9999] text-white w-[420px] max-w-[92vw] text-center transition-all duration-150 motion-reduce:transition-[opacity,visibility] -translate-x-1/2 ${
          isVisible
            ? "opacity-100 visible -translate-y-1/2"
            : "opacity-0 invisible -translate-y-[48%]"
        }"
      >
        <div
          class="sn-emblem sn-starting-emblem mx-auto mb-4"
          aria-hidden="true"
        >
          <span
            class="sn-emblem-sprite"
            style="background-image: url(${assetUrl("images/SovEmblemSprite.png")})"
          ></span>
        </div>
        <p class="font-display text-2xl text-white mb-2">
          ${translateText("game_starting_modal.title")}
        </p>
        <div class="sn-ornament mb-4" aria-hidden="true">
          <span></span><i></i><span></span>
        </div>
        <!-- The licence asks for this notice on the loading screen. -->
        <p class="sn-legal text-sm text-white/55">
          ${translateText("main.copyright")} ·
          <a
            href=${sourceUrl("CREDITS.md")}
            target="_blank"
            rel="noopener noreferrer"
            class="underline text-white/70 hover:text-white"
            >${translateText("game_starting_modal.credits")}</a
          >
        </p>
        <p class="sn-legal text-sm text-white/40 mt-1">
          ${translateText("game_starting_modal.code_license")}
        </p>
      </div>
    `;
  }

  show() {
    this.isVisible = true;
    this.requestUpdate();
  }

  hide() {
    this.isVisible = false;
    this.requestUpdate();
  }
}
