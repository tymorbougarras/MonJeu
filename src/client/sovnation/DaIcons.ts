import { assetUrl } from "@sovnation/shared/AssetUrls";
import { html } from "lit";

/**
 * The game's own small icons (the ones Tymor kept from the old interface),
 * drawn as masks in the text colour so each art direction tints them.
 */
const FILES: Record<string, string> = {
  settings: "images/SettingIconWhite.svg",
  help: "images/QuestionMarkIcon.svg",
  info: "images/InfoIconRegularWhite.svg",
  play: "images/PlayIconWhite.svg",
  team: "images/TeamIconSolidWhite.svg",
  plus: "images/PlusIconWhite.svg",
  chevron: "images/ChevronRightIconWhite.svg",
  back: "images/BackIconWhite.svg",
  close: "images/XIcon.svg",
  hourglass: "images/HourglassIconWhite.svg",
  target: "images/TargetIconWhite.svg",
  dice: "images/DiceIcon.svg",
  gold: "images/GoldCoinIcon.svg",
  sword: "images/SwordIconWhite.svg",
  shield: "images/ShieldIconWhite.svg",
  alliance: "images/AllianceIconWhite.svg",
  chat: "images/ChatIconWhite.svg",
  warning: "images/WarningIconWhite.svg",
  check: "images/CheckIconWhite.svg",
  lock: "images/LockIconWhite.svg",
  pause: "images/PauseIconWhite.svg",
  speed: "images/FastForwardIconSolidWhite.svg",
  exit: "images/ExitIconWhite.svg",
  leaderboard: "images/LeaderboardIconSolidWhite.svg",
  trade: "images/TradeShipIconWhite.svg",
  troops: "images/sov/troops.svg",
  army: "images/sov/army.svg",
  city: "images/sov/city.svg",
};

export function daIconUrl(name: string): string {
  return assetUrl(FILES[name] ?? `images/sov/${name}.svg`);
}

/** A mask icon in the current text colour, `size` px square. */
export function daIcon(name: string, size = 18) {
  return html`<span
    class="da-ic"
    aria-hidden="true"
    style="--i: url(${daIconUrl(name)}); --s: ${size}px"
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
