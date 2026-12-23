import { html, LitElement, render as litRender } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { daLeave, playDaLeave } from "../sovnation/Da";
import { translateText } from "../Utils";
import "./OfIcon";

/** How long the veil takes to clear once the card has started to leave. */
const VEIL_OUT_MS = 200;

/**
 * A reusable inline confirmation / acknowledgement dialog.
 *
 * Usage:
 * ```html
 * <confirm-dialog
 *   .message=${"Are you sure?"}
 *   variant="danger"
 *   @confirm=${() => doThing()}
 *   @cancel=${() => {}}
 * ></confirm-dialog>
 * ```
 *
 * For ban-style flows, add a textarea:
 * ```html
 * <confirm-dialog
 *   .message=${"Ban this player?"}
 *   variant="warning"
 *   textareaPlaceholder="Reason (optional)"
 *   @confirm=${(e) => ban(e.detail.text)}
 *   @cancel=${() => {}}
 * ></confirm-dialog>
 * ```
 *
 * While it is open the keyboard is its own: Escape cancels, Tab goes round
 * its buttons, and no key reaches what is behind it (a game goes on back
 * there: Escape used to do nothing, and the keys kept giving orders).
 * Its look is in styles/da/base.css (.da-ask), in the three art directions.
 */
@customElement("confirm-dialog")
export class ConfirmDialog extends LitElement {
  @property() heading = "";
  @property() message = "";
  @property() variant: "danger" | "warning" = "danger";
  @property() textareaPlaceholder = "";
  @property() confirmText = "";
  @property() cancelText = "";
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) showClose = false;
  @property({ type: Boolean }) wide = false;
  @property() buttons: "confirmCancel" | "confirmOnly" | "none" =
    "confirmCancel";

  @state() private text = "";

  private portal: HTMLDivElement | null = null;

  createRenderRoot() {
    return this;
  }

  /** What had the focus before, to give it back. */
  private focusBefore: Element | null = null;

  connectedCallback() {
    super.connectedCallback();
    this.focusBefore = document.activeElement;
    this.portal = document.createElement("div");
    document.body.appendChild(this.portal);
    window.addEventListener("keydown", this.onKeyDown, { capture: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKeyDown, { capture: true });
    if (this.portal) this.clear(this.portal);
    this.portal = null;
    if (
      this.focusBefore instanceof HTMLElement &&
      this.focusBefore.isConnected
    ) {
      this.focusBefore.focus({ preventScroll: true });
    }
    this.focusBefore = null;
  }

  /** The answer is given at once; what is seen leaves in its own way. */
  private clear(portal: HTMLElement): void {
    const veil = portal.querySelector<HTMLElement>(".da-ask");
    const card = portal.querySelector<HTMLElement>(".da-ask-card");
    const remove = () => {
      litRender(html``, portal);
      portal.remove();
    };
    if (!veil || !card || daLeave() === null || !card.animate) {
      remove();
      return;
    }
    portal.inert = true;
    veil.style.pointerEvents = "none";
    veil.animate(
      [
        { backgroundColor: getComputedStyle(veil).backgroundColor },
        { backgroundColor: "transparent" },
      ],
      { duration: VEIL_OUT_MS, easing: "ease-out", fill: "forwards" },
    );
    void playDaLeave(card).finally(remove);
  }

  protected firstUpdated(): void {
    // A dangerous answer is never one stray key away.
    this.portal
      ?.querySelector<HTMLElement>(
        this.textareaPlaceholder
          ? "textarea"
          : this.variant === "danger"
            ? "[data-ask-cancel]"
            : "[data-ask-confirm]",
      )
      ?.focus({ preventScroll: true });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Several can be open at once: the last one answers.
    const all = document.querySelectorAll(".da-ask");
    if (this.portal === null || !this.portal.contains(all[all.length - 1]))
      return;
    // The browser's own keys (reload, copy…) stay the browser's.
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopImmediatePropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      if (!this.disabled) this.handleCancel();
      return;
    }
    if (e.key !== "Tab") return;
    const stops = [
      ...this.portal.querySelectorAll<HTMLElement>(
        "button:not(:disabled), textarea",
      ),
    ];
    if (stops.length === 0) return;
    e.preventDefault();
    const at = stops.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 ? 0 : at + (e.shiftKey ? -1 : 1);
    stops[(next + stops.length) % stops.length].focus();
  };

  render() {
    if (this.portal) {
      litRender(this.renderOverlay(), this.portal);
    }
    return html``;
  }

  private renderOverlay() {
    const danger = this.variant === "danger";
    return html`
      <div
        class="da-ask"
        @click=${(e: Event) => {
          if (e.target === e.currentTarget) this.handleCancel();
        }}
        @contextmenu=${(e: Event) => e.preventDefault()}
      >
        <div
          class="da-panel da-ask-card ${this.wide ? "is-wide" : ""}"
          role=${this.buttons === "confirmCancel" ? "alertdialog" : "dialog"}
          aria-modal="true"
          data-tone=${this.variant}
        >
          ${
            this.showClose
              ? html`<button
                  type="button"
                  @click=${() => this.handleCancel()}
                  aria-label=${translateText("common.close")}
                  class="da-btn is-round da-ask-close"
                >
                  <of-icon name="close" size="14"></of-icon>
                </button>`
              : ""
          }
          <span class="da-ask-mark" aria-hidden="true">
            <of-icon name=${danger ? "warning" : "info"} size="20"></of-icon>
          </span>
          <div class="da-ask-words">
            ${
              this.heading
                ? html`<h2 class="da-title da-ask-title">${this.heading}</h2>`
                : ""
            }
            <!-- A property binding, so the template's own line breaks around
               it never reach pre-line. -->
            <p
              class="da-ask-text whitespace-pre-line"
              ?hidden=${this.message === ""}
              .textContent=${this.message}
            ></p>
          </div>
          ${
            this.textareaPlaceholder
              ? html`<textarea
                  .value=${this.text}
                  @input=${(e: Event) =>
                    (this.text = (e.target as HTMLTextAreaElement).value)}
                  maxlength="200"
                  rows="2"
                  placeholder="${this.textareaPlaceholder}"
                  class="da-ask-field"
                ></textarea>`
              : ""
          }
          ${
            this.buttons === "none"
              ? ""
              : html`<div class="da-ask-btns">
                  ${
                    this.buttons === "confirmCancel"
                      ? html`<button
                          type="button"
                          data-ask-cancel
                          @click=${() => this.handleCancel()}
                          ?disabled=${this.disabled}
                          class="da-btn"
                        >
                          ${this.cancelText || translateText("common.cancel")}
                        </button>`
                      : ""
                  }
                  <button
                    type="button"
                    data-ask-confirm
                    @click=${() => this.handleConfirm()}
                    ?disabled=${this.disabled}
                    class="da-btn ${danger ? "is-danger" : "is-pri"}"
                  >
                    ${this.confirmText || translateText("common.confirm")}
                  </button>
                </div>`
          }
        </div>
      </div>
    `;
  }

  private handleConfirm() {
    this.dispatchEvent(
      new CustomEvent("confirm", { detail: { text: this.text } }),
    );
    this.text = "";
  }

  private handleCancel() {
    this.dispatchEvent(new CustomEvent("cancel"));
    this.text = "";
  }
}
