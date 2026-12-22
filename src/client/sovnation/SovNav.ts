import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { translateText } from "../Utils";
import { currentDa, onDaChange, type Da } from "./Da";
import { openDaChooser } from "./DaChooser";
import { DA_GLOBE, daIcon, type UiIconName } from "./DaIcons";

/**
 * SovNation's top bar. Right: the interface style, Help, Settings and the
 * language. Left, once a page is open: the name, which leads back home.
 * The links are `.nav-menu-item[data-page]` buttons, which Navigation.ts
 * handles.
 */
@customElement("sov-nav")
export class SovNav extends LitElement {
  @state() private da: Da = currentDa();
  private stopDa?: () => void;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.stopDa = onDaChange((da) => (this.da = da));
  }

  disconnectedCallback(): void {
    this.stopDa?.();
    super.disconnectedCallback();
  }

  private link(page: string, key: string, icon: UiIconName) {
    return html`<button
      type="button"
      class="nav-menu-item da-btn da-nav-btn"
      data-page=${page}
    >
      ${daIcon(icon, 18)}<span>${translateText(key)}</span>
    </button>`;
  }

  render() {
    return html`
      <nav class="da-nav" aria-label="SovNation" data-da-nav=${this.da}>
        <button
          type="button"
          class="nav-menu-item da-nav-brand"
          data-page="page-play"
          aria-label="SovNation"
        >
          <span class="da-nav-mark" aria-hidden="true"
            >${this.da === "crise" ? daIcon("focus", 22) : DA_GLOBE}</span
          >
          <span class="da-nav-word" aria-hidden="true"
            >Sov<span>Nation</span></span
          >
          <span id="game-version" class="da-nav-version"></span>
        </button>
        <div class="da-nav-links">
          <button
            type="button"
            class="da-btn da-nav-btn"
            @click=${() => openDaChooser()}
          >
            <span class="da-nav-swatch" aria-hidden="true"
              ><i></i><i></i><i></i></span
            ><span>${translateText("sovnation.da.nav_style")}</span>
          </button>
          ${this.link("page-help", "sovnation.nav_help", "help")}
          ${this.link("page-settings", "sovnation.nav_settings", "settings")}
          <!-- Single instance: translateText() reads the active language
               from document.querySelector("lang-selector"). -->
          <lang-selector class="da-lang"></lang-selector>
        </div>
      </nav>
    `;
  }
}
