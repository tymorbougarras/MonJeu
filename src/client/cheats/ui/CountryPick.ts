import {
  type PlayerID,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import { html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { translateText } from "../../Utils";
import type { PlayerView } from "../../view";
import type { CheatDesk } from "../CheatDesk";
import type { CheatTools } from "../CheatTools";

/** Names shown before a search narrows them down. */
const MOST = 60;

/** The flag of a country, or its colour. */
export function countryMark(p: PlayerView): TemplateResult {
  const flag = p.cosmetics.flag;
  const color = p.territoryColor().toHex();
  return flag
    ? html`<img
        class="ct-flag"
        src=${assetUrl(flag)}
        alt=""
        style="--nation:${color}"
      />`
    : html`<i class="ct-flag" style="--nation:${color}"></i>`;
}

/** "You", "Tribe", or its share of the land. */
export function countryNote(p: PlayerView, desk: CheatDesk): string {
  if (p === desk.me()) return translateText("cheat_panel.you");
  const land = desk.game.numLandTiles() - desk.game.numTilesWithFallout();
  const share = (100 * p.numTilesOwned()) / Math.max(1, land);
  return `${share.toLocaleString(undefined, { maximumFractionDigits: 1 })} %`;
}

/** Without accents, for the search. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/**
 * Which country: a button with the one chosen, that unfolds into a list to
 * search; and next to it, one to click it on the map instead.
 */
@customElement("cheat-country")
export class CountryPick extends LitElement {
  @property({ attribute: false }) desk!: CheatDesk;
  @property({ attribute: false }) tools!: CheatTools;
  @property({ attribute: false }) value: PlayerID | null = null;
  @property({ attribute: false }) take!: (id: PlayerID | null) => void;
  @property({ attribute: false }) label = "";
  /** What "no country" is called here, when it can be chosen. */
  @property({ attribute: false }) nobody: string | null = null;
  /** Leaves this one out of the list. */
  @property({ attribute: false }) except: PlayerID | null = null;

  @state() private open = false;
  @state() private search = "";

  createRenderRoot() {
    return this;
  }

  private choose(id: PlayerID | null): void {
    this.open = false;
    this.search = "";
    this.take(id);
  }

  private onMap = (): void => {
    this.open = false;
    this.tools.arm({ kind: "pick", take: (p) => this.choose(p.id()) });
  };

  private toggle = async (): Promise<void> => {
    this.open = !this.open;
    if (!this.open) return;
    await this.updateComplete;
    this.querySelector<HTMLInputElement>("input")?.focus();
    this.querySelector(".ct-country-list")?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      this.open = false;
    } else if (e.key === "Enter") {
      const first = this.found()[0];
      if (first !== undefined) this.choose(first.id());
    }
  };

  private found(): PlayerView[] {
    const wanted = plain(this.search.trim());
    const all = this.desk.countries().filter((p) => p.id() !== this.except);
    const me = this.desk.me();
    const rank = (p: PlayerView) =>
      p === me ? 0 : p.type() === PlayerType.Bot ? 2 : 1;
    return all
      .filter((p) => wanted === "" || plain(p.displayName()).includes(wanted))
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, MOST);
  }

  render() {
    const p = this.desk.player(this.value);
    return html`
      <div class="ct-country">
        <button
          type="button"
          class="ct-country-now"
          aria-expanded=${this.open}
          aria-label=${this.label}
          @click=${this.toggle}
        >
          ${p === null ? html`<i class="ct-flag is-none"></i>` : countryMark(p)}
          <b>
            ${
              p?.displayName() ??
              this.nobody ??
              translateText("cheat_panel.choose_country")
            }
          </b>
          ${p === null ? nothing : html`<span>${countryNote(p, this.desk)}</span>`}
          <of-icon name="chevron-down" .size=${10}></of-icon>
        </button>
        <button
          type="button"
          class="ct-btn is-round"
          title=${translateText("cheat_panel.pick_on_map")}
          aria-label=${translateText("cheat_panel.pick_on_map")}
          @click=${this.onMap}
        >
          <of-icon name="picker" .size=${13}></of-icon>
        </button>
      </div>
      ${this.open ? this.list() : nothing}
    `;
  }

  private list(): TemplateResult {
    const found = this.found();
    return html`<div class="ct-country-list">
      <label class="ct-search">
        <of-icon name="search" .size=${11}></of-icon>
        <input
          type="text"
          autocomplete="off"
          spellcheck="false"
          placeholder=${translateText("cheat_panel.search_country")}
          .value=${this.search}
          @input=${(e: Event) =>
            (this.search = (e.target as HTMLInputElement).value)}
          @keydown=${this.onKey}
        />
      </label>
      <div class="ct-country-rows" role="listbox" aria-label=${this.label}>
        ${
          this.nobody === null
            ? nothing
            : html`<button
                type="button"
                role="option"
                aria-selected=${this.value === null}
                @click=${() => this.choose(null)}
              >
                <i class="ct-flag is-none"></i><b>${this.nobody}</b>
              </button>`
        }
        ${found.map(
          (p) =>
            html`<button
              type="button"
              role="option"
              aria-selected=${p.id() === this.value}
              @click=${() => this.choose(p.id())}
            >
              ${countryMark(p)}<b>${p.displayName()}</b>
              <span>
                ${
                  p.type() === PlayerType.Bot
                    ? translateText("cheat_panel.tribe")
                    : countryNote(p, this.desk)
                }
              </span>
            </button>`,
        )}
        ${
          found.length === 0
            ? html`<p class="ct-empty">
                ${translateText("cheat_panel.no_country_found")}
              </p>`
            : nothing
        }
      </div>
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "cheat-country": CountryPick;
  }
}
