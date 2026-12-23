import "./OfIcon";
import type { MapLayer } from "@sovnation/engine-api/game/MapFiles";
import { html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { UserSettings } from "../UserSettings";
import { translateText } from "../Utils";
import { BaseModal } from "./BaseModal";
import "./GraphicsAdvancedSettings";
import "./GraphicsPresetSelector";
import "./GraphicsPresetTools";
import { showStatsSetting, unlockedFpsSetting } from "./ui/FpsSettings";
import { hudOpacitySetting } from "./ui/HudOpacitySetting";
import {
  hudScaleSetting,
  notificationScaleSetting,
} from "./ui/HudScaleSetting";
import { mapQualitySetting } from "./ui/MapQualitySetting";
import { reduceMotionSetting } from "./ui/ReduceMotionSetting";

/** Reuses the shared controls and storage while leaving the map visible. */
@customElement("graphics-settings-modal")
export class GraphicsSettingsModal extends BaseModal {
  @property({ attribute: false }) mapLayers: MapLayer[] = [];
  private onReturn?: () => void;
  private readonly userSettings = new UserSettings();

  protected modalConfig() {
    return { sidePanel: true };
  }

  protected renderHeaderSlot() {
    return html`
      <div
        class="flex items-center justify-between gap-3 p-3 border-b border-(--da-line)"
      >
        <h2 class="text-base font-semibold text-white">
          ${translateText("user_setting.tab_graphics")}
        </h2>
        <button
          type="button"
          class="flex items-center justify-center w-8 h-8 rounded-sm text-(--da-sub) hover:text-(--da-ink) focus-visible:outline-2 focus-visible:outline-blue-400"
          aria-label=${translateText("common.close")}
          @click=${() => this.close()}
        >
          <of-icon name="close" class="h-5 w-5"></of-icon>
        </button>
      </div>
    `;
  }

  /** Unmount live controls on close so their settings listeners are released. */
  protected renderBody() {
    if (!this.isOpen()) return html``;
    return html`
      <div class="graphics-settings-panel flex flex-col px-4 pb-4">
        ${reduceMotionSetting(this.userSettings)} ${mapQualitySetting()}
        ${unlockedFpsSetting(this.userSettings)}
        ${showStatsSetting(this.userSettings)}
        ${hudOpacitySetting(this.userSettings)}
        ${hudScaleSetting(this.userSettings)}
        ${notificationScaleSetting(this.userSettings)}
        <graphics-advanced-settings
          class="flex flex-col"
          .mapLayers=${this.mapLayers}
        ></graphics-advanced-settings>
        <div
          class="text-(--da-sub) text-xs font-semibold uppercase tracking-wider pt-4 pb-2"
        >
          ${translateText("user_setting.graphics_preset_label")}
        </div>
        <graphics-preset-selector></graphics-preset-selector>
        <graphics-preset-tools></graphics-preset-tools>
      </div>
    `;
  }

  /** Capture the caller's return path for this opening only. */
  protected onOpen(args?: Record<string, unknown>) {
    this.onReturn =
      typeof args?.onReturn === "function"
        ? (args.onReturn as () => void)
        : undefined;
  }

  /** Navigation can dismiss silently instead of reopening the previous menu. */
  protected onClose(args?: Record<string, unknown>) {
    const onReturn = this.onReturn;
    this.onReturn = undefined;
    if (!args?.silent) onReturn?.();
  }
}
