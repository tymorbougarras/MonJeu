import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import { translateText } from "../Utils";

/**
 * The in-game interface's theme: light (cream panels, ink text) or dark
 * (grey-violet panels, cream text). Tymor found the dark HUD too dark
 * (15 Dec 2026), so light is the default. Only the HUD follows it: the map
 * and the homepage keep their own look.
 */
export type HudTheme = "light" | "dark";
export const HUD_THEMES: readonly HudTheme[] = ["light", "dark"];

const KEY = "settings.hudTheme";
const ROOT_CLASS = "sov-hud-light";

export function loadHudTheme(): HudTheme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** Puts the theme on <html>: the HUD's colours (hud.css) follow the class. */
export function applyHudTheme(theme: HudTheme = loadHudTheme()): void {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle(ROOT_CLASS, theme === "light");
}

export function saveHudTheme(theme: HudTheme): void {
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Private mode: the choice lasts for this page only.
  }
  applyHudTheme(theme);
}

/** The theme picker of the settings: two keys, Light and Dark. */
@customElement("sov-hud-theme")
export class SovHudThemePicker extends LitElement {
  @state() private theme: HudTheme = loadHudTheme();

  createRenderRoot() {
    return this;
  }

  private pick(theme: HudTheme) {
    this.theme = theme;
    saveHudTheme(theme);
  }

  render() {
    return html`
      <div class="sn-daynight sn-hudtheme">
        <div class="sn-daynight-head">
          <span class="sn-daynight-title"
            >${translateText("sovnation.hud_theme")}</span
          >
          <span class="sn-daynight-desc"
            >${translateText("sovnation.hud_theme_desc")}</span
          >
        </div>
        <div class="sn-daynight-keys" role="radiogroup">
          ${HUD_THEMES.map(
            (t) => html`
              <button
                type="button"
                role="radio"
                class="sn-daynight-key"
                data-hud-theme=${t}
                aria-checked=${this.theme === t ? "true" : "false"}
                @click=${() => this.pick(t)}
              >
                <span class="sn-daynight-glyph" aria-hidden="true"
                  >${t === "light" ? "☀" : "☾"}</span
                >
                ${translateText(`sovnation.hud_theme_${t}`)}
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }
}
