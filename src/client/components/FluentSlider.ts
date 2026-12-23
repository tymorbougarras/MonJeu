import { LitElement, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { translateText } from "../Utils";

@customElement("fluent-slider")
export class FluentSlider extends LitElement {
  createRenderRoot() {
    return this;
  }

  @property({ type: Number }) value = 0;
  @property({ type: Number }) min = 0;
  @property({ type: Number }) max = 400;
  @property({ type: Number }) step = 1;
  @property({ type: String }) labelKey = "";
  @property({ type: String }) disabledKey = "";
  @property({ type: Number }) defaultValue: number | undefined = undefined;
  @property({ type: String }) defaultLabelKey = "";

  @state() private isEditing = false;

  @query("input[type='number']") private numberInput!: HTMLInputElement;

  private dispatchValueChange() {
    this.dispatchEvent(
      new CustomEvent("value-changed", {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private handleSliderInput(e: Event) {
    const target = e.target as HTMLInputElement;
    this.value = target.valueAsNumber;
  }

  private handleSliderChange(e: Event) {
    const target = e.target as HTMLInputElement;
    this.value = target.valueAsNumber;
    this.dispatchValueChange();
  }

  private handleNumberInput(e: Event) {
    const target = e.target as HTMLInputElement;
    let val = target.valueAsNumber;
    if (isNaN(val)) {
      val = this.min;
    }
    if (val < this.min) val = this.min;
    if (val > this.max) val = this.max;
    this.value = val;
    // Don't dispatch value change on every input - only on blur/enter
  }

  private handleNumberComplete() {
    // Dispatch the value change when editing is complete
    this.dispatchValueChange();
  }

  private handleNumberKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      this.isEditing = false;
      this.handleNumberComplete();
    }
  }

  private enableEditing() {
    this.isEditing = true;
    void this.updateComplete.then(() => this.numberInput?.focus());
  }

  render() {
    // How full the track is drawn (.da-range, styles/da/menus-details.css).
    const share =
      this.max === this.min
        ? 0
        : (this.value - this.min) / (this.max - this.min);
    return html`
      <div
        class="flex flex-col items-center justify-center gap-1 w-full text-center"
      >
        <input
          type="range"
          .min=${this.min}
          .max=${this.max}
          .step=${this.step}
          .valueAsNumber=${this.value}
          style="--at: ${share}"
          class="da-range w-full p-0 m-0"
          aria-label=${this.labelKey ? translateText(this.labelKey) : nothing}
          @input=${this.handleSliderInput}
          @change=${this.handleSliderChange}
        />
        <div
          class="text-xs uppercase font-bold tracking-wider text-center w-full leading-tight mb-1 flex flex-col items-center ${
            this.value > 0 ? "text-white" : "text-white/60"
          }"
        >
          <span>${this.labelKey ? translateText(this.labelKey) : ""}</span>
          ${
            this.isEditing
              ? html`<input
                  type="number"
                  .min=${this.min}
                  .max=${this.max}
                  .valueAsNumber=${this.value}
                  class="w-[60px] bg-black/60 text-white border border-white/20 text-center rounded text-sm p-1 leading-none font-bold font-inherit mt-1 focus:outline-none focus:border-blue-500"
                  @input=${this.handleNumberInput}
                  @blur=${() => {
                    this.isEditing = false;
                    this.handleNumberComplete();
                  }}
                  @keydown=${this.handleNumberKeyDown}
                />`
              : html`<span
                  class="cursor-pointer min-w-[60px] inline-block text-center text-sm font-bold select-none hover:text-white transition-colors mt-1 ${
                    this.value > 0 ? "text-white" : "text-white/60"
                  }"
                  role="button"
                  tabindex="0"
                  @click=${this.enableEditing}
                  @keydown=${(e: KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      this.enableEditing();
                      e.preventDefault();
                    }
                  }}
                >
                  ${
                    this.value === 0 && this.disabledKey
                      ? translateText(this.disabledKey)
                      : this.defaultValue !== undefined &&
                          this.value === this.defaultValue &&
                          this.defaultLabelKey
                        ? html`${this.value}
                            <span class="text-white/40 uppercase"
                              >(${translateText(this.defaultLabelKey)})</span
                            >`
                        : this.value
                  }
                </span>`
          }
        </div>
      </div>
    `;
  }
}
