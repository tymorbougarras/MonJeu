import { LitElement, html, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import manifest from "resources/maps/world4000/manifest.json";
import { loadModal } from "../LazyModals";
import {
  LOCAL_SAVES_CHANGED_EVENT,
  type LocalSavedGame,
  localSavedGames,
} from "../LocalSavedGames";
import type { SinglePlayerModal } from "../SinglePlayerModal";
import type { UsernameInput } from "../UsernameInput";
import { renderDuration, showToast, translateText } from "../Utils";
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
  /** The button pressed, while the window it opens still loads. */
  @state() private busy: string | null = null;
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

  /** True when the name can't start a game: its field then says why. */
  private refused(): boolean {
    const input = document.querySelector(
      "username-input",
    ) as UsernameInput | null;
    if (input === null || input.canPlay()) return false;
    input.refuseLaunch();
    return true;
  }

  /**
   * Loads a window's module and hands the window to `go`. Until then `button`
   * shows it was heard: on a slow line that is a while. Another button
   * pressed meanwhile takes over: the last click is the one that opens.
   */
  private async launch(
    button: string,
    tag: string,
    go: (modal: Element | null) => void,
  ): Promise<void> {
    if (this.refused()) return;
    this.busy = button;
    try {
      await loadModal(tag);
      if (this.busy === button) go(document.querySelector(tag));
    } catch (err) {
      console.error(`${tag} failed to load:`, err);
      if (this.busy === button) {
        showToast(translateText("common.backend_unreachable"), "red");
      }
    } finally {
      if (this.busy === button) this.busy = null;
    }
  }

  private isBusy(button: string) {
    return this.busy === button ? "true" : nothing;
  }

  private open(button: string, tag: string) {
    void this.launch(button, tag, (modal) => {
      (modal as { open?: () => void } | null)?.open?.();
    });
  }

  private findUnfinished = async () => {
    const saves = await localSavedGames.list();
    if (saves === false) return;
    this.unfinished = saves.find((s) => s.auto) ?? null;
  };

  private resume = () => {
    const save = this.unfinished;
    if (save === null) return;
    void this.launch("resume", "single-player-modal", (modal) => {
      void (modal as SinglePlayerModal | null)?.resumeLocalSave(save.id);
    });
  };

  private testPc = () => {
    void this.launch("test", "single-player-modal", (modal) => {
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
      aria-busy=${this.isBusy("resume")}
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

  private solo = () => this.open("solo", "single-player-modal");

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
  private host = () => this.open("host", "host-lobby-modal");
  private join = () => this.open("join", "join-lobby-modal");
  /** Not open yet: the click says so, and the "Soon" tag is stamped again. */
  private notYet = (e: Event) => {
    showToast(translateText("sovnation.online_soon"), "red");
    const tag = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
      ".da-soon",
    );
    if (tag === null) return;
    tag.classList.remove("is-pressed");
    void tag.offsetWidth;
    tag.classList.add("is-pressed");
  };
  private tutorial = () => {
    if (this.refused()) return;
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
          <button
            type="button"
            class="da-play"
            aria-busy=${this.isBusy("solo")}
            @click=${this.solo}
          >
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
              aria-disabled=${soloOnly ? "true" : nothing}
              aria-busy=${this.isBusy("host")}
              @click=${soloOnly ? this.notYet : this.host}
            >
              ${daIcon("team", 20)} ${translateText("sovnation.create_game")}
              ${soon}
            </button>
            <button
              type="button"
              class="da-btn da-home-sec"
              aria-disabled=${soloOnly ? "true" : nothing}
              aria-busy=${this.isBusy("join")}
              @click=${soloOnly ? this.notYet : this.join}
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
              aria-busy=${this.isBusy("test")}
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
