import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";

/**
 * SovNation's top bar: the logo and the few pages a player needs. The links
 * are `.nav-menu-item[data-page]` buttons, which Navigation.ts handles.
 */
@customElement("sov-nav")
export class SovNav extends LitElement {
  createRenderRoot() {
    return this;
  }

  private link(page: string, key: string) {
    return html`<button
      type="button"
      class="nav-menu-item sn-nav-link"
      data-page=${page}
      data-i18n=${key}
    ></button>`;
  }

  render() {
    return html`
      <nav class="sn-nav" aria-label="SovNation">
        <button
          type="button"
          class="nav-menu-item sn-brand"
          data-page="page-play"
          aria-label="SovNation"
        >
          <img
            class="sn-brand-mark pixelated"
            src=${assetUrl("images/SovEmblem.png")}
            alt=""
          />
          <img
            class="sn-brand-word pixelated"
            src=${assetUrl("images/SovWordmark.png")}
            alt=""
          />
          <span id="game-version" class="sn-version"></span>
        </button>
        <div class="sn-nav-links">
          ${this.link("page-play", "sovnation.nav_play")}
          ${this.link("page-help", "sovnation.nav_help")}
          ${this.link("page-settings", "sovnation.nav_settings")}
        </div>
      </nav>
    `;
  }
}
