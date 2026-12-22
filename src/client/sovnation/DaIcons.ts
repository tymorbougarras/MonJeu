import { assetUrl } from "@sovnation/shared/AssetUrls";
import { html } from "lit";
import { currentDa, type Da } from "./Da";

/**
 * The interface's own icons: one family, drawn once per art direction (solid
 * in Atlas, pen and ink wash in Dossier, sharp outline in Salle de crise).
 * scripts/sovnation/icons_ui.py writes them to resources/images/ui/<da>/.
 */
export const UI_ICONS = [
  "ai",
  "alliance",
  "arrow-left",
  "book",
  "break-alliance",
  "bug",
  "build",
  "cart",
  "chat",
  "check",
  "chevron-down",
  "chevron-right",
  "chevron-up",
  "clan",
  "clock",
  "close",
  "coins",
  "columns",
  "compass",
  "crown",
  "cycle",
  "dice",
  "disconnected",
  "donate-gold",
  "donate-troops",
  "embargo",
  "emoji",
  "enter",
  "exit",
  "export",
  "fast-forward",
  "file",
  "fire",
  "flag",
  "focus",
  "fullscreen",
  "fullscreen-exit",
  "gauge",
  "globe",
  "help",
  "hourglass",
  "incognito",
  "info",
  "info-mark",
  "leaf",
  "learn",
  "link",
  "lock",
  "map",
  "max",
  "medal",
  "minus",
  "monitor",
  "moon",
  "mountains",
  "nation",
  "pause",
  "peace",
  "play",
  "player",
  "plus",
  "ranking",
  "replay",
  "report",
  "save",
  "search",
  "settings",
  "share",
  "shield",
  "strategy",
  "sun",
  "swap",
  "sword",
  "target",
  "team",
  "trade",
  "trade-ship",
  "traitor",
  "trash",
  "tribe",
  "upgrade",
  "warning",
] as const;

export type UiIconName = (typeof UI_ICONS)[number];

/**
 * An interface icon's file in an art direction: white, for a mask or an
 * <img> on a coloured ground. Call it while rendering, not once at import:
 * the player can change the style in the middle of a game.
 */
export function uiIconUrl(name: UiIconName, da: Da = currentDa()): string {
  return assetUrl(`images/ui/${da}/${name}.svg`);
}

/** A mask icon in the current text colour, `size` px square. */
export function daIcon(name: UiIconName, size = 18) {
  return html`<span
    class="da-ic"
    aria-hidden="true"
    style="--i: url(${uiIconUrl(name)}); --s: ${size}px"
  ></span>`;
}

/** The globe of the SovNation emblem, line-drawn in currentColor. */
export const DA_GLOBE = html`<svg
  class="da-globe"
  viewBox="0 0 58 58"
  fill="none"
  stroke="currentColor"
  stroke-width="3.2"
  stroke-linecap="round"
  aria-hidden="true"
>
  <circle cx="29" cy="29" r="23"></circle>
  <ellipse cx="29" cy="29" rx="10.5" ry="23"></ellipse>
  <path d="M6 29h46M10 17h38M10 41h38"></path>
</svg>`;
