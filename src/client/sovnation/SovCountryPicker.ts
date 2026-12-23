import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import manifest from "resources/maps/world4000/manifest.json";
import { playCue } from "../sound/CuePlayer";
import { drawerCue } from "../sound/DeskSounds";
import { flagTones } from "../theme/SovTones";
import { UserSettings } from "../UserSettings";
import { translateText } from "../Utils";
import { playDaLeave } from "./Da";
import { daIcon } from "./DaIcons";
import { countryName, nationOfFlag } from "./NationNames";

/** What "My colour" starts from: the game's violet. */
const DEFAULT_OWN_COLOR = "#8b3fd9";

interface Country {
  code: string;
  name: string;
}

/** Heard from whatever scrolls. */
const SCROLLS = { capture: true, passive: true };

/**
 * The countries of the Earth map: the ones a player can play as. A region
 * flying its country's flag (Hawaii) isn't a second one of them.
 */
export const COUNTRIES: Country[] = (
  manifest.nations as { flag?: string; name: string }[]
)
  .filter((n): n is Country & { flag: string } => n.flag !== undefined)
  .filter((n) => nationOfFlag(n.flag)?.name === n.name)
  .map((n) => ({ code: n.flag, name: n.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Lower case, without accents: "bresil" finds "Brésil". */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * "Play as a country": pick one of the Earth's nations to play as. You take
 * its flag and its two colours, and that nation leaves the game (there is
 * only one France). A colour of your own can replace the flag's.
 * Stored in UserSettings: the flag as "country:<code>", the colour apart.
 */
@customElement("sov-country-picker")
export class SovCountryPicker extends LitElement {
  @state() private code: string | null = null;
  @state() private color: string | null = null;
  @state() private openList = false;
  /** The list is in the page: a moment longer than open, while it leaves. */
  @state() private drawn = false;
  @state() private query = "";

  private settings = new UserSettings();

  /**
   * The list is a popover, in the browser's top layer: the launch card's
   * entry animations make each of its rows a stacking context, which drew
   * the list under the buttons below it and cut it at the card's edge.
   */
  private panel(): HTMLElement | null {
    return this.querySelector<HTMLElement>(".sn-country-panel");
  }

  protected updated(changed: Map<string, unknown>): void {
    if (!changed.has("openList")) {
      // The first name found is on top, and the one Enter takes.
      if (changed.has("query")) {
        this.querySelector(".sn-country-list")?.scrollTo?.(0, 0);
      }
      return;
    }
    const panel = this.panel();
    if (panel === null) return;
    if (!this.openList) {
      void this.letLeave(panel);
      return;
    }
    if (panel.inert) {
      // Opened again while it was leaving: it stays.
      for (const a of panel.getAnimations?.() ?? []) a.cancel();
      panel.inert = false;
    } else panel.showPopover?.();
    this.place();
    this.querySelector<HTMLInputElement>(".sn-country-search")?.focus();
    this.querySelector(".sn-country-item.is-selected")?.scrollIntoView({
      block: "nearest",
    });
  }

  /** The choice is made at once; the list then leaves in its own way. */
  private async letLeave(panel: HTMLElement): Promise<void> {
    panel.inert = true;
    await playDaLeave(panel);
    if (!this.openList) this.drawn = false;
  }

  /** Puts the list under its button, or above it when there is more room. */
  private place = () => {
    const panel = this.panel();
    const button = this.querySelector(".sn-country-current");
    if (panel === null || button === null) return;
    const r = button.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 18;
    const above = r.top - 18;
    const up = below < 320 && above > below;
    panel.style.left = `${r.left - 8}px`;
    panel.style.width = `${r.width + 16}px`;
    panel.style.top = up ? "auto" : `${r.bottom + 6}px`;
    panel.style.bottom = up ? `${window.innerHeight - r.top + 6}px` : "auto";
    panel.style.maxHeight = `${Math.min(440, up ? above : below)}px`;
  };

  private onOutside = (e: PointerEvent) => {
    if (this.openList && !this.contains(e.target as Node)) this.close();
  };

  private toggle = () => {
    if (this.openList) {
      this.close();
      return;
    }
    this.query = "";
    this.drawn = true;
    this.openList = true;
    drawerCue("open");
  };

  private close() {
    if (this.openList) drawerCue("close");
    this.openList = false;
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      this.focusButton();
    }
  };

  private focusButton() {
    this.querySelector<HTMLElement>(".sn-country-current")?.focus();
  }

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    const flag = this.settings.getFlag();
    const code = flag?.startsWith("country:")
      ? flag.slice("country:".length)
      : null;
    this.code = COUNTRIES.some((c) => c.code === code) ? code : null;
    this.color = this.settings.getSovColor();
    document.addEventListener("pointerdown", this.onOutside);
    window.addEventListener("resize", this.place);
    // On a low window the page scrolls: the list goes with its button.
    document.addEventListener("scroll", this.place, SCROLLS);
  }

  disconnectedCallback(): void {
    document.removeEventListener("pointerdown", this.onOutside);
    window.removeEventListener("resize", this.place);
    document.removeEventListener("scroll", this.place, SCROLLS);
    super.disconnectedCallback();
  }

  private pick(code: string | null, e: Event) {
    playCue("ui/confirm");
    this.code = code;
    if (code === null) this.settings.clearFlag(true);
    else this.settings.setFlag(`country:${code}`);
    this.close();
    // Taken with the keyboard: it goes on from the button, not from the top
    // of the page.
    if ((e as MouseEvent).detail === 0) this.focusButton();
  }

  private setColor(color: string | null) {
    this.color = color;
    this.settings.setSovColor(color);
  }

  /** The colour swatch: the chosen colour, else the flag's two tones. */
  private swatch() {
    if (this.color !== null) {
      return html`<span
        class="sn-swatch"
        style="background:${this.color}"
      ></span>`;
    }
    const tones = this.code ? flagTones(`/flags/${this.code}.svg`) : null;
    if (tones === null) return nothing;
    return html`<span
      class="sn-swatch"
      style="background: linear-gradient(135deg, ${tones.primary.toHex()} 0 55%, ${tones.secondary.toHex()} 55%)"
    ></span>`;
  }

  render() {
    const lang = document.documentElement.lang || "en";
    const countries =
      lang === "en"
        ? COUNTRIES
        : COUNTRIES.map((c) => ({
            code: c.code,
            name: c.code === "aq" ? c.name : countryName(c.code, lang, c.name),
          })).sort((a, b) => a.name.localeCompare(b.name, lang));
    const current = countries.find((c) => c.code === this.code);
    const q = plain(this.query.trim());
    const list = q
      ? countries.filter((c) => plain(c.name).includes(q))
      : countries;
    return html`
      <div class="sn-country">
        <label class="sn-label">${translateText("sovnation.play_as")}</label>
        <button
          type="button"
          class="sn-country-current"
          aria-expanded=${this.openList}
          @click=${this.toggle}
        >
          ${keyed(
            this.code,
            html`${
                current
                  ? html`<img
                      class="sn-flag"
                      src=${assetUrl(`flags/${current.code}.svg`)}
                      alt=""
                    />`
                  : html`<span class="sn-flag sn-flag-none"></span>`
              }
              <span class="sn-country-name"
                >${current?.name ?? translateText("sovnation.no_country")}</span
              >`,
          )}
          ${this.swatch()}
          <span class="sn-chevron">${daIcon("chevron-down", 16)}</span>
        </button>

        ${
          this.drawn
            ? html`<div
                class="sn-country-panel"
                popover="manual"
                @keydown=${this.onKey}
              >
                <input
                  class="sn-country-search"
                  type="search"
                  .value=${this.query}
                  placeholder=${translateText("sovnation.search_country")}
                  @input=${(e: Event) =>
                    (this.query = (e.target as HTMLInputElement).value)}
                  @keydown=${(e: KeyboardEvent) => {
                    if (e.key === "Enter" && q && list.length > 0) {
                      // Or the key would press the button it goes back to.
                      e.preventDefault();
                      this.pick(list[0].code, e);
                    }
                  }}
                />
                <div class="sn-country-list" role="listbox">
                  ${
                    // Not among the results of a search: read there, "No
                    // country" said that nothing was found.
                    q
                      ? nothing
                      : html`<button
                          type="button"
                          class="sn-country-item ${
                            this.code === null ? "is-selected" : ""
                          }"
                          role="option"
                          aria-selected=${this.code === null}
                          @click=${(e: Event) => this.pick(null, e)}
                        >
                          <span class="sn-flag sn-flag-none"></span>
                          <span>${translateText("sovnation.no_country")}</span>
                        </button>`
                  }
                  ${
                    list.length === 0
                      ? html`<p class="sn-country-none">
                          ${translateText("sovnation.country_not_found")}
                        </p>`
                      : nothing
                  }
                  ${list.map(
                    (c) =>
                      html`<button
                        type="button"
                        class="sn-country-item ${
                          c.code === this.code ? "is-selected" : ""
                        }"
                        role="option"
                        aria-selected=${c.code === this.code}
                        @click=${(e: Event) => this.pick(c.code, e)}
                      >
                        <img
                          class="sn-flag"
                          loading="lazy"
                          src=${assetUrl(`flags/${c.code}.svg`)}
                          alt=""
                        />
                        <span>${c.name}</span>
                      </button>`,
                  )}
                </div>
              </div>`
            : nothing
        }

        <div class="sn-country-colors">
          <button
            type="button"
            class="sn-chip ${this.color === null ? "is-on" : ""}"
            @click=${() => this.setColor(null)}
          >
            ${translateText(
              this.code ? "sovnation.flag_colors" : "sovnation.auto_colors",
            )}
          </button>
          <label class="sn-chip ${this.color !== null ? "is-on" : ""}">
            ${translateText("sovnation.my_color")}
            <input
              type="color"
              .value=${this.color ?? DEFAULT_OWN_COLOR}
              @click=${() => {
                // The picker says nothing when it closes on the colour it
                // opened with, so opening it already takes that colour.
                if (this.color === null) this.setColor(DEFAULT_OWN_COLOR);
              }}
              @input=${(e: Event) =>
                this.setColor((e.target as HTMLInputElement).value)}
            />
          </label>
        </div>
      </div>
    `;
  }
}
