import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import { translateText } from "../Utils";
import { playDaLeave } from "./Da";
import { daIcon } from "./DaIcons";

const DISMISSED_KEY = "sovnation:smallScreen";
/** Narrower than any layout of the game screen, or no mouse at all. */
const TOO_SMALL = "(max-width: 819px), (hover: none) and (pointer: coarse)";

/**
 * SovNation is a computer game (Tymor, 21 Dec 2026: no phone version). On a
 * phone, a page says so instead of a broken screen; it can be passed.
 */
@customElement("small-screen-note")
export class SmallScreenNote extends LitElement {
  @state() private shown = false;
  private query?: MediaQueryList;
  private leaving = false;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.query = window.matchMedia?.(TOO_SMALL);
    this.query?.addEventListener?.("change", this.check);
    this.check();
  }

  disconnectedCallback(): void {
    this.query?.removeEventListener?.("change", this.check);
    super.disconnectedCallback();
  }

  private check = () => {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(DISMISSED_KEY) === "1";
    } catch {
      // No session storage: the note shows again on the next page.
    }
    this.shown = (this.query?.matches ?? false) && !dismissed;
  };

  /** The second tap of a double one stays here too, not on the page behind. */
  private dismiss = async () => {
    if (this.leaving) return;
    this.leaving = true;
    try {
      sessionStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Dismissed for this page only.
    }
    const note = this.querySelector<HTMLElement>(".sov-small-screen");
    if (note !== null) await playDaLeave(note);
    this.leaving = false;
    this.shown = false;
  };

  render() {
    if (!this.shown) return nothing;
    return html`<div class="sov-small-screen" role="dialog">
      <span class="sov-small-mark">${daIcon("target", 40)}</span>
      <h2 class="da-title">${translateText("small_screen.title")}</h2>
      <p>${translateText("small_screen.text")}</p>
      <button type="button" class="da-btn is-pri" @click=${this.dismiss}>
        ${translateText("small_screen.anyway")}
      </button>
    </div>`;
  }
}
