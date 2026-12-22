import { html } from "lit";
import {
  MAP_QUALITIES,
  type MapQualityChoice,
  mapQualityChoice,
  setMapQualityChoice,
} from "../../MapQuality";
import { translateText } from "../../Utils";
import "../baseComponents/setting/SettingSelect";

/** How finely the map is drawn, in the settings page and in game. */
export function mapQualitySetting() {
  return html`
    <setting-select
      id="map-quality-select"
      label=${translateText("user_setting.map_quality_label")}
      description=${translateText("user_setting.map_quality_desc")}
      .options=${(["auto", ...MAP_QUALITIES] as const).map((value) => ({
        value,
        label: translateText(`user_setting.map_quality_${value}`),
      }))}
      .value=${mapQualityChoice()}
      @change=${(event: CustomEvent<{ value: MapQualityChoice }>) =>
        setMapQualityChoice(event.detail.value)}
    ></setting-select>
  `;
}
