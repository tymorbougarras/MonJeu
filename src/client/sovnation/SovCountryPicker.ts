import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import manifest from "resources/maps/world4000/manifest.json";
import { flagTones } from "../theme/SovTones";
import { UserSettings } from "../UserSettings";
import { translateText } from "../Utils";

interface Country {
  code: string;
  name: string;
}

/** The countries of the Earth map: the ones a player can play as. */
const COUNTRIES: Country[] = (
  manifest.nations as { flag?: string; name: string }[]
)
  .filter((n): n is Country & { flag: string } => n.flag !== undefined)
  .map((n) => ({ code: n.flag, name: n.name }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * The country's name in the page's language. Only real country codes have
 * one; the map's regions (Texas, Quebec, Siberia…) keep their own name.
 */
function localName(c: Country, lang: string): string {
  if (!/^[a-z]{2}$/.test(c.code) || c.code === "aq") return c.name;
  try {
    return (
      new Intl.DisplayNames([lang], { type: "region" }).of(
        c.code.toUpperCase(),
      ) ?? c.name
    );
  } catch {
    return c.name;
  }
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
  @state() private query = "";

  private settings = new UserSettings();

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
  }

  private pick(code: string | null) {
    this.code = code;
    if (code === null) this.settings.clearFlag(true);
    else this.settings.setFlag(`country:${code}`);
    this.openList = false;
    this.query = "";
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
            name: localName(c, lang),
          })).sort((a, b) => a.name.localeCompare(b.name, lang));
    const current = countries.find((c) => c.code === this.code);
    const q = this.query.trim().toLowerCase();
    const list = q
      ? countries.filter((c) => c.name.toLowerCase().includes(q))
      : countries;
    return html`
      <div class="sn-country">
        <label class="sn-label">${translateText("sovnation.play_as")}</label>
        <button
          type="button"
          class="sn-country-current"
          aria-expanded=${this.openList}
          @click=${() => (this.openList = !this.openList)}
        >
          ${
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
          >
          ${this.swatch()}
          <span class="sn-chevron" aria-hidden="true">▾</span>
        </button>

        ${
          this.openList
            ? html`<div class="sn-country-panel">
                <input
                  class="sn-country-search"
                  type="search"
                  .value=${this.query}
                  placeholder=${translateText("sovnation.search_country")}
                  @input=${(e: Event) =>
                    (this.query = (e.target as HTMLInputElement).value)}
                />
                <div class="sn-country-list" role="listbox">
                  <button
                    type="button"
                    class="sn-country-item"
                    @click=${() => this.pick(null)}
                  >
                    <span class="sn-flag sn-flag-none"></span>
                    <span>${translateText("sovnation.no_country")}</span>
                  </button>
                  ${list.map(
                    (c) =>
                      html`<button
                        type="button"
                        class="sn-country-item ${
                          c.code === this.code ? "is-selected" : ""
                        }"
                        role="option"
                        aria-selected=${c.code === this.code}
                        @click=${() => this.pick(c.code)}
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
              .value=${this.color ?? "#8b3fd9"}
              @input=${(e: Event) =>
                this.setColor((e.target as HTMLInputElement).value)}
            />
          </label>
        </div>
      </div>
    `;
  }
}
