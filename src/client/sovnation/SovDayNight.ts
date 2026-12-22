import { LitElement, html } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../components/OfIcon";
import type { OfIconName } from "../components/OfIcon";
import { leaveNightPreset } from "../GraphicsPresets";
import { mapWithoutLights, onMapQualityChoice } from "../MapQuality";
import {
  DAY_NIGHT_MODES,
  type DayNightMode,
  loadDayNightMode,
  saveDayNightMode,
} from "../render/gl/utils/SunPosition";
import { UserSettings } from "../UserSettings";
import { translateText } from "../Utils";

const ICON: Record<DayNightMode, OfIconName> = {
  cycle: "day-night",
  real: "clock",
  day: "sun",
  night: "moon",
};

/**
 * The day/night picker: four keys (moving cycle, real time, always
 * day, always night). The map's renderer follows the choice at once.
 */
@customElement("sov-day-night")
export class SovDayNight extends LitElement {
  @state() private mode: DayNightMode = loadDayNightMode();
  private stopListening: (() => void) | null = null;

  createRenderRoot() {
    return this;
  }

  // The Night preset changes the mode too.
  private readonly onMode = (e: Event) => {
    this.mode = (e as CustomEvent<DayNightMode>).detail;
  };

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("sov-day-night", this.onMode);
    this.stopListening = onMapQualityChoice(() => this.requestUpdate());
  }

  disconnectedCallback(): void {
    window.removeEventListener("sov-day-night", this.onMode);
    this.stopListening?.();
    super.disconnectedCallback();
  }

  private pick(mode: DayNightMode) {
    if (mode !== "night") leaveNightPreset(new UserSettings());
    saveDayNightMode(mode);
  }

  render() {
    return html`
      <div class="sn-daynight">
        <div class="sn-daynight-head">
          <span class="sn-daynight-title"
            >${translateText("sovnation.day_night")}</span
          >
          <span class="sn-daynight-desc"
            >${translateText(
              mapWithoutLights()
                ? "sovnation.day_night_no_lights"
                : `sovnation.day_night_${this.mode}_desc`,
            )}</span
          >
        </div>
        <div class="sn-daynight-keys" role="radiogroup">
          ${DAY_NIGHT_MODES.map(
            (m) => html`
              <button
                type="button"
                role="radio"
                class="sn-daynight-key"
                aria-checked=${this.mode === m ? "true" : "false"}
                @click=${() => this.pick(m)}
              >
                <of-icon name=${ICON[m]} size="16"></of-icon>
                <span>${translateText(`sovnation.day_night_${m}`)}</span>
              </button>
            `,
          )}
        </div>
      </div>
    `;
  }
}
