import { LitElement, html, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";

let made = 0;

@customElement("setting-slider")
export class SettingSlider extends LitElement {
  @property() label = "Setting";
  @property() description = "";
  @property({ type: Number }) value = 0;
  @property({ type: Number }) min = 0;
  @property({ type: Number }) max = 100;
  // Graphics options tune fractional values (opacities, scale factors), which
  // a whole-number slider cannot express.
  @property({ type: Number }) step = 1;
  @property({ type: Boolean }) easter = false;
  @property() unit = "%";
  @property({ attribute: false }) formatValue?: (value: number) => string;

  private readonly trackId = `setting-slider-${++made}`;

  createRenderRoot() {
    return this;
  }

  private handleInput(e: Event) {
    const input = e.target as HTMLInputElement;
    this.value = Number(input.value);
    this.updateSliderStyle(input);

    this.dispatchEvent(
      new CustomEvent("change", {
        detail: { value: this.value },
        bubbles: true,
        composed: true,
      }),
    );
  }

  /**
   * This component renders into light DOM, so the inner <input>'s native
   * `change` (fired on release) would bubble to the parent's `@change`
   * listener alongside the CustomEvent from `handleInput`, with no `detail`.
   */
  private stopNativeChange(e: Event) {
    e.stopPropagation();
  }

  private updateSliderStyle(slider: HTMLInputElement) {
    const at = (this.value - this.min) / (this.max - this.min);
    slider.style.setProperty(
      "--at",
      String(Number.isFinite(at) ? Math.max(0, Math.min(1, at)) : 0),
    );
  }

  /**
   * The filled part of the track (.da-range) reads a CSS custom property, which
   * `handleInput` sets during a drag. Setting `.value` from outside — "Reset
   * to defaults", or reopening the tab — moves the thumb but left the fill
   * where it was.
   */
  protected updated(changed: PropertyValues) {
    if (!changed.has("value") && !changed.has("min") && !changed.has("max")) {
      return;
    }
    const slider = this.renderRoot.querySelector(
      "input[type=range]",
    ) as HTMLInputElement | null;
    if (slider) this.updateSliderStyle(slider);
  }

  firstUpdated() {
    const slider = this.renderRoot.querySelector(
      "input[type=range]",
    ) as HTMLInputElement;
    if (slider) this.updateSliderStyle(slider);
  }

  render() {
    const rainbowClass = this.easter
      ? "bg-[linear-gradient(270deg,#990033,#996600,#336600,#008080,#1c3f99,#5e0099,#990033)] bg-[length:1400%_1400%] text-white hover:bg-[linear-gradient(270deg,#990033,#996600,#336600,#008080,#1c3f99,#5e0099,#990033)]"
      : "";

    return html`
      <div
        class="flex flex-col sm:flex-row sm:items-center sm:justify-between w-full p-4 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 transition-all gap-3 sm:gap-4 ${rainbowClass}"
      >
        <div class="flex flex-col flex-1 min-w-0 sm:mr-4">
          <label
            class="text-white font-bold text-base block mb-1"
            for=${this.trackId}
            >${this.label}</label
          >
          <div class="text-white/50 text-sm leading-snug">
            ${this.description}
          </div>
        </div>

        <div
          class="flex flex-col items-start sm:items-end gap-2 shrink-0 sm:w-auto sm:w-[200px]"
        >
          <div class="flex items-center gap-2 w-full">
            <span
              class="da-num text-white text-sm shrink-0 text-right min-w-[3ch]"
              >${
                this.formatValue
                  ? this.formatValue(this.value)
                  : `${this.value}${this.unit}`
              }</span
            >
            <input
              type="range"
              id=${this.trackId}
              class="da-range flex-1 w-auto"
              min=${this.min}
              max=${this.max}
              step=${this.step}
              .value=${String(this.value)}
              @input=${this.handleInput}
              @change=${this.stopNativeChange}
            />
          </div>
        </div>
      </div>
    `;
  }
}
