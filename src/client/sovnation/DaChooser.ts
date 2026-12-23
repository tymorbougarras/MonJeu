import { assetUrl } from "@sovnation/shared/AssetUrls";
import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { drawerCue } from "../sound/DeskSounds";
import { prefersReducedMotion } from "../utilities/ReducedMotion";
import { translateText } from "../Utils";
import "../components/OfIcon";
import {
  DAS,
  applyDa,
  currentDa,
  onDaChange,
  playDaLeave,
  saveDa,
  savedDa,
  type Da,
} from "./Da";

/** How long the chosen card's mark is seen before the chooser goes. */
const STAMP_MS = 260;

/**
 * The art-direction chooser. On first launch it fills the screen and asks
 * the player to pick one of the three personalities; the nav's Style button
 * and the settings open it again. Each card is drawn in its own direction,
 * and pointing at one previews it on the whole page.
 */
@customElement("sov-da-chooser")
export class SovDaChooser extends LitElement {
  /** First launch: no way out but choosing. */
  @property({ type: Boolean }) firstRun = false;
  @state() private picked: Da = currentDa();
  /** The card just chosen: stamped before the chooser goes. */
  @state() private chosen: Da | null = null;
  /** What had the focus before, to give it back. */
  private focusBefore: Element | null = null;
  private previewTimer: number | undefined;
  private leaving = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.focusBefore = document.activeElement;
    drawerCue("open");
    document.addEventListener("keydown", this.onKey);
  }

  disconnectedCallback(): void {
    document.removeEventListener("keydown", this.onKey);
    window.clearTimeout(this.previewTimer);
    const back = this.focusBefore;
    if (back instanceof HTMLElement && back.isConnected) {
      back.focus({ preventScroll: true });
    }
    super.disconnectedCallback();
  }

  /** The keyboard starts here, on no card: a card with the focus is tried on
   *  the whole page. */
  protected firstUpdated(): void {
    this.querySelector<HTMLElement>(".da-chooser")?.focus({
      preventScroll: true,
    });
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && !this.firstRun) {
      e.stopPropagation();
      void this.close(savedDa() ?? currentDa(), false);
      return;
    }
    if (e.key !== "Tab") return;
    // Tab goes round the choices, never into the page behind.
    const stops = [...this.querySelectorAll<HTMLElement>("button")];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 && e.shiftKey ? 0 : at + (e.shiftKey ? -1 : 1);
    e.preventDefault();
    stops[(next + stops.length) % stops.length]?.focus();
  };

  private preview(da: Da) {
    if (this.leaving) return;
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => applyDa(da), 90);
  }

  private endPreview = () => {
    if (this.leaving) return;
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(
      () => applyDa(savedDa() ?? this.picked),
      160,
    );
  };

  /** To the end it keeps the clicks for itself: the second one of a double
   *  click used to fall on the page behind, and start a game there. */
  private async close(da: Da, save: boolean) {
    if (this.leaving) return;
    this.leaving = true;
    window.clearTimeout(this.previewTimer);
    if (save) saveDa(da);
    else {
      applyDa(da);
      drawerCue("close");
    }
    if (save && !prefersReducedMotion()) {
      // The style is on already; the time to see one's mark on its card.
      this.chosen = da;
      await new Promise((seen) => window.setTimeout(seen, STAMP_MS));
    }
    const box = this.querySelector(".da-chooser");
    this.classList.add("is-leaving");
    if (box) await playDaLeave(box);
    this.remove();
  }

  /** The style in use, for the card's button: the one just chosen, if any. */
  private isCurrent(da: Da): boolean {
    return (this.chosen ?? savedDa()) === da;
  }

  render() {
    return html`
      <div
        class="da-chooser ${this.firstRun ? "is-first" : ""}"
        role="dialog"
        tabindex="-1"
        aria-modal="true"
        aria-labelledby="da-chooser-title"
      >
        <div class="da-chooser-head">
          <h2 id="da-chooser-title" class="da-title">
            ${translateText("sovnation.da.choose_title")}
          </h2>
          <p>${translateText("sovnation.da.choose_sub")}</p>
          ${
            this.firstRun
              ? nothing
              : html`<button
                  type="button"
                  class="da-btn is-round da-chooser-x"
                  aria-label=${translateText("common.close")}
                  @click=${() => this.close(savedDa() ?? currentDa(), false)}
                >
                  <of-icon name="close" size="14"></of-icon>
                </button>`
          }
        </div>
        <div class="da-chooser-cards" @mouseleave=${this.endPreview}>
          ${DAS.map(
            (da, i) => html`
              <button
                type="button"
                data-da=${da}
                data-sound="confirm"
                class="da-panel da-chooser-card ${
                  this.isCurrent(da) ? "is-current" : ""
                } ${this.chosen === da ? "is-chosen" : ""}"
                style="--i: ${i}"
                @mouseenter=${() => this.preview(da)}
                @focus=${() => this.preview(da)}
                @click=${() => {
                  this.picked = da;
                  void this.close(da, true);
                }}
              >
                <img
                  class="da-chooser-shot"
                  src=${assetUrl(`images/da/preview-${da}.webp`)}
                  alt=""
                />
                <span class="da-chooser-name da-title"
                  >${translateText(`sovnation.da.${da}_name`)}</span
                >
                <span class="da-chooser-desc"
                  >${translateText(`sovnation.da.${da}_desc`)}</span
                >
                <span class="da-btn is-pri da-chooser-go"
                  >${
                    this.isCurrent(da)
                      ? translateText("sovnation.da.current")
                      : translateText("sovnation.da.choose_btn")
                  }</span
                >
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }
}

/** Opens the chooser over the page (once). */
export function openDaChooser(opts: { firstRun?: boolean } = {}): void {
  if (document.querySelector("sov-da-chooser")) return;
  const el = document.createElement("sov-da-chooser") as SovDaChooser;
  el.firstRun = opts.firstRun === true;
  document.body.appendChild(el);
}

/**
 * The style setting, inside the settings pages: three small keys, one per
 * direction, each in its own look.
 */
@customElement("sov-da-setting")
export class SovDaSetting extends LitElement {
  @state() private da: Da = currentDa();
  private stop?: () => void;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.da = currentDa();
    this.stop = onDaChange((da) => (this.da = da));
  }

  disconnectedCallback(): void {
    this.stop?.();
    super.disconnectedCallback();
  }

  render() {
    return html`
      <div class="da-setting">
        <div class="da-setting-head">
          <span class="da-setting-title"
            >${translateText("sovnation.da.setting_title")}</span
          >
          <span class="da-setting-desc"
            >${translateText("sovnation.da.setting_desc")}</span
          >
        </div>
        <div class="da-setting-keys" role="radiogroup">
          ${DAS.map(
            (da) => html`
              <button
                type="button"
                role="radio"
                data-da=${da}
                class="da-panel da-setting-key"
                aria-checked=${this.da === da ? "true" : "false"}
                @click=${() => saveDa(da)}
              >
                <img
                  src=${assetUrl(`images/da/preview-${da}.webp`)}
                  alt=""
                  loading="lazy"
                />
                <span class="da-title"
                  >${translateText(`sovnation.da.${da}_name`)}</span
                >
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }
}
