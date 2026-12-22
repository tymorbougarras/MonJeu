import { html, LitElement, type TemplateResult } from "lit";
import { translateText } from "../Utils";
import "../components/OfIcon";

/**
 * The full screen on which the story of a game is shown once it is over: its
 * film, its front page. A box in the page's own art direction over the veiled
 * map; it keeps the keyboard to itself and gives the focus back when it goes.
 */

/** Over the end screen (10010), under a question to the player (10020). */
const LAYER = 10015;

export abstract class StoryStage extends LitElement {
  /** Once it is closed, by whatever way. */
  onClosed: () => void = () => {};
  private opener: Element | null = null;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.opener = document.activeElement;
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("keyup", this.onKeyUp, true);
  }

  disconnectedCallback(): void {
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    super.disconnectedCallback();
    if (this.opener instanceof HTMLElement) {
      this.opener.focus({ preventScroll: true });
    }
    this.onClosed();
  }

  protected firstUpdated(): void {
    this.querySelector<HTMLElement>("[role=dialog]")?.focus({
      preventScroll: true,
    });
  }

  close(): void {
    this.remove();
  }

  /** What it is called, over the box. */
  protected abstract heading(): string;
  protected abstract content(): TemplateResult;
  /** A key that means something here: true when it did. */
  protected onOwnKey(_e: KeyboardEvent): boolean {
    return false;
  }

  // The game listens to the whole window: nothing typed here is an order.
  private onKeyUp = (e: KeyboardEvent): void => e.stopImmediatePropagation();
  private onKey = (e: KeyboardEvent): void => {
    e.stopImmediatePropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      if (!e.repeat) this.close();
      return;
    }
    if (e.key === "Tab") this.keepIn(e);
    else if (this.onOwnKey(e)) e.preventDefault();
  };

  /** Tab goes round inside the box. */
  private keepIn(e: KeyboardEvent): void {
    const stops = [
      ...this.querySelectorAll<HTMLElement>(
        "button:not(:disabled), input:not(:disabled), a[href]",
      ),
    ];
    if (stops.length === 0) return;
    const last = stops[stops.length - 1];
    const now = document.activeElement;
    const isOut = !(now instanceof HTMLElement) || !stops.includes(now);
    if (e.shiftKey ? now === stops[0] || isOut : now === last || isOut) {
      e.preventDefault();
      (e.shiftKey ? last : stops[0]).focus();
    }
  }

  render(): TemplateResult {
    return html`
      <style>
        ${STYLE}
      </style>
      <div class="story-veil" @contextmenu=${(e: Event) => e.preventDefault()}>
        <section
          class="da-panel da-enter story-box"
          role="dialog"
          aria-modal="true"
          aria-labelledby="story-title"
          tabindex="-1"
        >
          <header class="story-head">
            <h2 class="da-title" id="story-title">${this.heading()}</h2>
            <button
              type="button"
              class="da-btn is-round is-sm"
              title=${translateText("common.close")}
              aria-label=${translateText("common.close")}
              @click=${() => this.close()}
            >
              <of-icon name="close" size="18"></of-icon>
            </button>
          </header>
          ${this.content()}
        </section>
      </div>
    `;
  }
}

const STYLE = `
.story-veil {
  position: fixed;
  inset: 0;
  z-index: ${LAYER};
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(var(--da-ink-rgb) / 0.55);
  background: rgb(10 7 12 / 0.72);
  user-select: none;
}
.story-box {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-width: 100%;
  max-height: calc(100dvh - 32px);
  padding: 14px 18px 16px;
  color: var(--da-ink);
  background: var(--da-surface-solid);
  background-size: var(--da-surface-size);
  outline: none;
}
.story-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.story-head h2 {
  margin: 0;
  font-size: 22px;
  line-height: 1.2;
}
.story-head .da-btn.is-round.is-sm {
  width: 36px;
  min-height: 36px;
  flex: none;
}
`;
