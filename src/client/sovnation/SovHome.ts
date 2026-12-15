import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";
import { whenModalLoaded } from "../LazyModals";
import type { UsernameInput } from "../UsernameInput";
import { translateText } from "../Utils";
import { PLAY_AGAIN_KEY } from "./PlayAgain";
import "./SovCountryPicker";

/**
 * SovNation's homepage, written from scratch. Left: the emblem (a pixel
 * globe turning in MUN'int-style laurels) and the name. Right: your player
 * name and the doors — create or join a game with friends first, then solo
 * and the tutorial. It keeps the
 * #page-play id that Navigation.ts shows and hides.
 */
/**
 * The static test build (scripts/sovnation/buildStatic.ts) has no game
 * server: only solo works there, so online play shows as coming soon.
 */
export function isSoloOnlyBuild(): boolean {
  return (
    (globalThis as { __SOV_SOLO_ONLY__?: boolean }).__SOV_SOLO_ONLY__ === true
  );
}

@customElement("sov-home")
export class SovHome extends LitElement {
  createRenderRoot() {
    return this;
  }

  private canPlay(): boolean {
    const input = document.querySelector(
      "username-input",
    ) as UsernameInput | null;
    return input ? input.canPlay() : true;
  }

  private open(tag: string) {
    if (!this.canPlay()) return;
    whenModalLoaded(tag, () => {
      (document.querySelector(tag) as { open?: () => void } | null)?.open?.();
    });
  }

  private solo = () => this.open("single-player-modal");

  /** "Play again" on a solo end screen lands here: the solo window opens. */
  protected firstUpdated(): void {
    let again = false;
    try {
      again = sessionStorage.getItem(PLAY_AGAIN_KEY) === "1";
      sessionStorage.removeItem(PLAY_AGAIN_KEY);
    } catch {
      // No session storage: nothing to resume.
    }
    if (again) setTimeout(this.solo, 600);
  }
  private host = () => this.open("host-lobby-modal");
  private join = () => this.open("join-lobby-modal");
  private tutorial = () => {
    if (!this.canPlay()) return;
    document.dispatchEvent(new CustomEvent("start-tutorial"));
  };

  render() {
    const sprite = assetUrl("images/SovEmblemSprite.png");
    const soloOnly = isSoloOnlyBuild();
    return html`
      <section id="page-play" class="sn-home">
        <rewards-modal class="absolute"></rewards-modal>
        <!-- Kept for Main.ts, which drives the public-lobby feed and join
             state through it; SovNation shows its own buttons instead. -->
        <game-mode-selector hidden></game-mode-selector>

        <!-- Left: the emblem and the name. -->
        <div class="sn-col sn-col-brand">
          <div class="sn-emblem" aria-hidden="true">
            <span class="sn-emblem-halo"></span>
            <span
              class="sn-emblem-sprite"
              style="background-image: url(${sprite})"
            ></span>
            <span class="sn-emblem-shine"></span>
          </div>
          <!-- The name in MUN'int's condensed capitals: SOV white,
               NATION cream. -->
          <h1 class="sn-title" aria-label="SovNation">
            <span aria-hidden="true">SOV<span>NATION</span></span>
          </h1>
          <div class="sn-ornament" aria-hidden="true">
            <span></span><i></i><span></span>
          </div>
          <p class="sn-tagline" data-i18n="sovnation.tagline"></p>
        </div>

        <!-- Right: get into a game. Solo comes first until multiplayer ships. -->
        <div class="sn-col sn-col-play">
          <div class="sn-card sn-identity">
            <label class="sn-label" data-i18n="sovnation.your_name"></label>
            <username-input class="sn-username" simple></username-input>
            <sov-country-picker></sov-country-picker>
          </div>

          <button
            type="button"
            class="sn-btn sn-btn-primary"
            @click=${this.solo}
          >
            <span
              class="sn-btn-kicker"
              data-i18n="sovnation.solo_kicker"
            ></span>
            <span class="sn-btn-label" data-i18n="sovnation.play_solo"></span>
          </button>

          <div
            class="sn-actions-even ${soloOnly ? "is-soon" : ""}"
            title=${soloOnly ? translateText("sovnation.online_soon") : ""}
          >
            ${
              soloOnly
                ? html`<span class="sn-soon-badge"
                    >${translateText("sovnation.soon")}</span
                  >`
                : ""
            }
            <button
              type="button"
              class="sn-btn sn-btn-outline"
              ?disabled=${soloOnly}
              @click=${this.host}
            >
              <span
                class="sn-btn-kicker"
                data-i18n="sovnation.multiplayer"
              ></span>
              <span
                class="sn-btn-label"
                data-i18n="sovnation.create_game"
              ></span>
            </button>
            <button
              type="button"
              class="sn-btn sn-btn-outline"
              ?disabled=${soloOnly}
              @click=${this.join}
            >
              <span class="sn-btn-label" data-i18n="sovnation.join_game"></span>
            </button>
          </div>

          <div class="sn-divider" aria-hidden="true">
            <span></span><i></i><span></span>
          </div>

          <button
            type="button"
            class="sn-btn sn-btn-cream"
            @click=${this.tutorial}
          >
            <span class="sn-btn-label" data-i18n="sovnation.tutorial"></span>
          </button>
        </div>
      </section>
    `;
  }
}
