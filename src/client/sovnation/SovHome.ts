import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import manifest from "resources/maps/world4000/manifest.json";
import { whenModalLoaded } from "../LazyModals";
import {
  LOCAL_SAVES_CHANGED_EVENT,
  type LocalSavedGame,
  localSavedGames,
} from "../LocalSavedGames";
import type { SinglePlayerModal } from "../SinglePlayerModal";
import type { UsernameInput } from "../UsernameInput";
import { renderDuration, translateText } from "../Utils";
import { currentDa, onDaChange, type Da } from "./Da";
import { DA_GLOBE, daIcon } from "./DaIcons";
import { PLAY_AGAIN_KEY } from "./PlayAgain";
import { isSoloOnlyBuild } from "./SoloOnly";
import "./SovCountryPicker";

/** The nations of the Earth map, for the homepage's "N nations". */
const NATIONS = (manifest.nations as unknown[]).length;

/**
 * SovNation's homepage in the three art directions (Da.ts). Left: the
 * emblem, the name, a line and three facts. Right: one card to get into a
 * game: your name, your nation, Play solo, then the online doors and the
 * tutorial. The map of the game is the backdrop (#da-bg in index.html).
 * It keeps the #page-play id that Navigation.ts shows and hides.
 */
@customElement("sov-home")
export class SovHome extends LitElement {
  @state() private da: Da = currentDa();
  /** The last solo game left unfinished in this browser. */
  @state() private unfinished: LocalSavedGame | null = null;
  private stopDa?: () => void;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.stopDa = onDaChange((da) => (this.da = da));
    window.addEventListener(LOCAL_SAVES_CHANGED_EVENT, this.findUnfinished);
    void this.findUnfinished();
  }

  disconnectedCallback(): void {
    window.removeEventListener(LOCAL_SAVES_CHANGED_EVENT, this.findUnfinished);
    this.stopDa?.();
    super.disconnectedCallback();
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

  private findUnfinished = async () => {
    const saves = await localSavedGames.list();
    if (saves === false) return;
    this.unfinished = saves.find((s) => s.auto) ?? null;
  };

  private resume = () => {
    const save = this.unfinished;
    if (save === null || !this.canPlay()) return;
    whenModalLoaded("single-player-modal", () => {
      const modal = document.querySelector("single-player-modal");
      void (modal as SinglePlayerModal | null)?.resumeLocalSave(save.id);
    });
  };

  private testPc = () => {
    if (!this.canPlay()) return;
    whenModalLoaded("single-player-modal", () => {
      const modal = document.querySelector("single-player-modal");
      void (modal as SinglePlayerModal | null)?.startPcTest();
    });
  };

  private renderResume() {
    const save = this.unfinished;
    if (save === null) return nothing;
    return html`<button
      type="button"
      class="da-btn da-home-resume"
      data-resume-game
      @click=${this.resume}
    >
      ${daIcon("replay", 22)}
      <span class="da-play-text">
        <b>${translateText("sovnation.home.resume")}</b>
        <span
          >${translateText("sovnation.home.resume_line", {
            time: renderDuration(save.tick / 10),
            date: new Date(save.createdAt).toLocaleString(undefined, {
              dateStyle: "short",
              timeStyle: "short",
            }),
          })}</span
        >
      </span>
    </button>`;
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

  private emblem() {
    return html`<div class="da-emblem" aria-hidden="true">
      ${this.da === "crise" ? daIcon("focus", 36) : DA_GLOBE}
    </div>`;
  }

  private renderTitle() {
    return html`<h1 class="da-home-title" aria-label="SovNation">
      <span aria-hidden="true">Sov<span>Nation</span></span>
    </h1>`;
  }

  /** The top of the card: a filing form in the Dossier direction. */
  private cardHead() {
    if (this.da !== "dossier") return nothing;
    return html`<span class="da-stamp"
        >${translateText("sovnation.home.dossier_stamp")}</span
      >
      <span class="da-lab"
        >${translateText("sovnation.home.dossier_kicker")}</span
      >
      <h2 class="da-home-card-title da-title">
        ${translateText("sovnation.home.dossier_head")}
      </h2>`;
  }

  render() {
    const soloOnly = isSoloOnlyBuild();
    const soon = soloOnly
      ? html`<span class="da-soon">${translateText("sovnation.soon")}</span>`
      : nothing;
    const nameLabel =
      this.da === "dossier"
        ? translateText("sovnation.home.dossier_name")
        : translateText("sovnation.your_name");
    return html`
      <section id="page-play" class="da-home" data-da-home=${this.da}>
        <rewards-modal class="absolute"></rewards-modal>
        <!-- Kept for Main.ts, which drives the public-lobby feed and join
             state through it; SovNation shows its own buttons instead. -->
        <game-mode-selector hidden></game-mode-selector>

        <div class="da-home-brand">
          ${this.emblem()} ${this.renderTitle()}
          <p class="da-home-tagline">
            ${translateText(`sovnation.home.tagline_${this.da}`, {
              n: NATIONS,
            })}
          </p>
          <div class="da-home-chips">
            <span class="da-chip"
              >${daIcon("team", 16)}
              ${translateText("sovnation.home.chip_nations", {
                n: NATIONS,
              })}</span
            >
            <span class="da-chip"
              >${daIcon("hourglass", 16)}
              ${translateText("sovnation.home.chip_length")}</span
            >
            <span class="da-chip"
              >${daIcon("target", 16)}
              ${translateText("sovnation.home.chip_goal")}</span
            >
          </div>
        </div>

        <div class="da-panel da-home-card da-enter">
          ${this.cardHead()}
          <div class="da-field">
            <label class="da-lab">${nameLabel}</label>
            <username-input class="da-username" simple></username-input>
          </div>
          <sov-country-picker></sov-country-picker>

          ${this.renderResume()}
          <button type="button" class="da-play" @click=${this.solo}>
            <span class="da-play-icon">${daIcon("play", 24)}</span>
            <span class="da-play-text">
              <b>${translateText("sovnation.play_solo")}</b>
              <span>${translateText("sovnation.solo_kicker")}</span>
            </span>
            ${daIcon("chevron-right", 18)}
          </button>

          <div
            class="da-home-row"
            title=${soloOnly ? translateText("sovnation.online_soon") : ""}
          >
            <button
              type="button"
              class="da-btn da-home-sec"
              ?disabled=${soloOnly}
              @click=${this.host}
            >
              ${daIcon("team", 20)} ${translateText("sovnation.create_game")}
              ${soon}
            </button>
            <button
              type="button"
              class="da-btn da-home-sec"
              ?disabled=${soloOnly}
              @click=${this.join}
            >
              ${daIcon("enter", 20)}
              ${translateText("sovnation.home.join_short")} ${soon}
            </button>
          </div>

          <div class="da-home-links">
            <button type="button" class="da-home-tuto" @click=${this.tutorial}>
              ${daIcon("learn", 20)} ${translateText("sovnation.home.learn")}
            </button>
            <button
              type="button"
              class="da-home-tuto"
              data-test-pc
              @click=${this.testPc}
            >
              ${daIcon("gauge", 20)}
              ${translateText("sovnation.pc_test.button")}
            </button>
          </div>
        </div>
      </section>
    `;
  }
}
