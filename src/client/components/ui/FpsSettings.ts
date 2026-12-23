import { html } from "lit";
import type { UserSettings } from "../../UserSettings";
import { translateText } from "../../Utils";
import "../baseComponents/setting/SettingToggle";

/** The map drawn as often as the screen can, not near 60 times a second. */
export function unlockedFpsSetting(settings: UserSettings) {
  return html`
    <setting-toggle
      label=${translateText("user_setting.unlocked_fps_label")}
      description=${translateText("user_setting.unlocked_fps_desc")}
      id="unlocked-fps-toggle"
      .checked=${settings.unlockedFps()}
      @change=${(event: Event) =>
        settings.setUnlockedFps((event.target as HTMLInputElement).checked)}
    ></setting-toggle>
  `;
}

/** The FPS counter at the top of the screen; `key` shows and hides it too. */
export function showStatsSetting(settings: UserSettings, key = "") {
  const description = translateText("user_setting.show_stats_desc");
  return html`
    <setting-toggle
      label=${translateText("user_setting.show_stats_label")}
      description=${
        key
          ? translateText("user_setting.show_stats_desc_key", {
              description,
              key,
            })
          : description
      }
      id="show-stats-toggle"
      .checked=${settings.showStats()}
      @change=${(event: Event) =>
        settings.setShowStats((event.target as HTMLInputElement).checked)}
    ></setting-toggle>
  `;
}
