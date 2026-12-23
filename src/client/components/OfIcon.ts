import { assetUrl } from "@sovnation/shared/AssetUrls";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { onDaChange } from "../sovnation/Da";
import { type UiIconName, uiIconUrl } from "../sovnation/DaIcons";

/** `ui` follows the art direction; `file` is the same drawing everywhere. */
type IconSource = { ui: UiIconName } | { file: string };

export const OF_ICONS = {
  // The interface (scripts/sovnation/icons_ui.py): one drawing per style.
  close: { ui: "close" },
  back: { ui: "arrow-left" },
  check: { ui: "check" },
  focus: { ui: "focus" },
  "chevron-right": { ui: "chevron-right" },
  plus: { ui: "plus" },
  minus: { ui: "minus" },
  hourglass: { ui: "hourglass" },
  settings: { ui: "settings" },
  graphics: { ui: "monitor" },
  terrain: { ui: "mountains" },
  debug: { ui: "bug" },
  save: { ui: "save" },
  exit: { ui: "exit" },
  share: { ui: "share" },
  land: { ui: "flag" },
  leaderboard: { ui: "ranking" },
  team: { ui: "team" },
  "leaderboard-outline": { ui: "ranking" },
  "team-outline": { ui: "team" },
  columns: { ui: "columns" },
  clan: { ui: "clan" },
  player: { ui: "player" },
  "player-type": { ui: "ai" },
  gold: { ui: "coins" },
  max: { ui: "max" },
  traitor: { ui: "traitor" },
  trade: { ui: "trade" },
  embargo: { ui: "embargo" },
  disconnected: { ui: "disconnected" },
  alliance: { ui: "alliance" },
  "alliance-request": { ui: "alliance" },
  "break-alliance": { ui: "break-alliance" },
  chat: { ui: "chat" },
  emoji: { ui: "emoji" },
  target: { ui: "target" },
  "donate-troops": { ui: "donate-troops" },
  "donate-gold": { ui: "donate-gold" },
  report: { ui: "report" },
  shield: { ui: "shield" },
  nation: { ui: "nation" },
  tribe: { ui: "tribe" },
  trash: { ui: "trash" },
  upgrade: { ui: "upgrade" },
  swap: { ui: "swap" },
  sword: { ui: "sword" },
  explosion: { ui: "explosion" },
  fire: { ui: "fire" },
  info: { ui: "info" },
  "face-friendly": { ui: "face-friendly" },
  "face-wary": { ui: "face-wary" },
  "face-hostile": { ui: "face-hostile" },
  offline: { ui: "offline" },
  warning: { ui: "warning" },
  lock: { ui: "lock" },
  "trade-ship": { ui: "trade-ship" },
  help: { ui: "help" },
  file: { ui: "file" },
  film: { ui: "film" },
  newspaper: { ui: "newspaper" },
  sound: { ui: "sound" },
  "sound-off": { ui: "sound-off" },
  incognito: { ui: "incognito" },
  learn: { ui: "learn" },
  map: { ui: "map" },
  gauge: { ui: "gauge" },
  globe: { ui: "globe" },
  crown: { ui: "crown" },
  leaf: { ui: "leaf" },
  book: { ui: "book" },
  "chevron-down": { ui: "chevron-down" },
  "chevron-up": { ui: "chevron-up" },
  play: { ui: "play" },
  pause: { ui: "pause" },
  peace: { ui: "peace" },
  speed: { ui: "fast-forward" },
  search: { ui: "search" },
  medal: { ui: "medal" },
  operations: { ui: "strategy" },
  buy: { ui: "cart" },
  build: { ui: "build" },
  replay: { ui: "replay" },
  cycle: { ui: "cycle" },
  seasons: { ui: "seasons" },
  "day-night": { ui: "day-night" },
  clock: { ui: "clock" },
  sun: { ui: "sun" },
  moon: { ui: "moon" },
  export: { ui: "export" },
  fullscreen: { ui: "fullscreen" },
  "fullscreen-exit": { ui: "fullscreen-exit" },
  // The solo test panel (cheats/ui).
  bolt: { ui: "bolt" },
  brush: { ui: "brush" },
  camera: { ui: "camera" },
  eye: { ui: "eye" },
  flask: { ui: "flask" },
  heart: { ui: "heart" },
  infinity: { ui: "infinity" },
  picker: { ui: "picker" },
  pin: { ui: "pin" },
  place: { ui: "place" },
  skull: { ui: "skull" },
  snowflake: { ui: "snowflake" },
  sparkle: { ui: "sparkle" },
  star: { ui: "star" },
  stone: { ui: "stone" },
  step: { ui: "step" },
  "swap-country": { ui: "swap-country" },
  wrench: { ui: "wrench" },
  storm: { ui: "storm" },
  rain: { ui: "rain" },
  hurricane: { ui: "hurricane" },
  heat: { ui: "heat" },
  drought: { ui: "drought" },
  flood: { ui: "flood" },
  cold: { ui: "cold" },
  quake: { ui: "quake" },
  "trend-up": { ui: "trend-up" },
  "trend-down": { ui: "trend-down" },
  virus: { ui: "virus" },
  megaphone: { ui: "megaphone" },
  waves: { ui: "waves" },
  wind: { ui: "wind" },
  barricade: { ui: "barricade" },
  diamond: { ui: "diamond" },
  beetle: { ui: "beetle" },
  // The ground under the cursor (the corner card).
  house: { ui: "house" },
  ruin: { ui: "ruin" },
  tree: { ui: "tree" },
  paw: { ui: "paw" },
  road: { ui: "road" },
  river: { ui: "river" },
  field: { ui: "field" },
  snow: { ui: "snow" },
  cloud: { ui: "cloud" },
  mud: { ui: "mud" },
  "fire-wild": { ui: "fire-wild" },
  trench: { ui: "trench" },
  train: { ui: "train" },
  fighter: { ui: "fighter" },
  plane: { ui: "plane" },
  desert: { ui: "desert" },
  fallout: { ui: "fallout" },
  // Units, buildings and their menus (scripts/sovnation/icons_game.py): the
  // same silhouettes as on the map, in every style.
  troops: { file: "sov/troops.svg" },
  city: { file: "sov/city.svg" },
  factory: { file: "sov/factory.svg" },
  port: { file: "sov/port.svg" },
  "missile-silo": { file: "sov/missile-silo.svg" },
  "sam-launcher": { file: "sov/sam-launcher.svg" },
  warship: { file: "sov/warship.svg" },
  boat: { file: "sov/boat.svg" },
  "emp-missile": { file: "sov/emp-missile.svg" },
  "atom-bomb": { file: "sov/atom-bomb.svg" },
  "hydrogen-bomb": { file: "sov/hydrogen-bomb.svg" },
  mirv: { file: "sov/mirv.svg" },
  "defense-post": { file: "sov/defense-post.svg" },
  farm: { file: "sov/farm.svg" },
  airport: { file: "sov/airport.svg" },
  carrier: { file: "sov/carrier.svg" },
  submarine: { file: "sov/submarine.svg" },
  "coastal-battery": { file: "sov/coastal-battery.svg" },
  "military-bridge": { file: "sov/military-bridge.svg" },
  airlift: { file: "sov/airlift.svg" },
  bomber: { file: "sov/bomber.svg" },
  // The coordinated attacks (Operations board).
  salvo: { file: "sov/salvo.svg" },
  saturation: { file: "sov/saturation.svg" },
  landing: { file: "sov/landing.svg" },
  assault: { file: "sov/assault.svg" },
  army: { file: "sov/army.svg" },
  "fleet-order": { file: "sov/fleet-order.svg" },
  "war-support": { file: "sov/war-support.svg" },
  strait: { file: "sov/strait.svg" },
  hunt: { file: "sov/hunt.svg" },
  "oil-well": { file: "sov/oil-well.svg" },
  "gas-field": { file: "sov/gas-field.svg" },
  "gold-mine": { file: "sov/gold-mine.svg" },
  "grain-fields": { file: "sov/grain-fields.svg" },
  plantation: { file: "sov/plantation.svg" },
  fishery: { file: "sov/fishery.svg" },
  "rare-earth-mine": { file: "sov/rare-earth-mine.svg" },
  "lumber-camp": { file: "sov/lumber-camp.svg" },
  "uranium-mine": { file: "sov/uranium-mine.svg" },
  "cat-economy": { file: "sov/cat-economy.svg" },
  "cat-defense": { file: "sov/cat-defense.svg" },
  "cat-forces": { file: "sov/cat-forces.svg" },
  "cat-nuclear": { file: "sov/cat-nuclear.svg" },
  "cat-resources": { file: "sov/cat-resources.svg" },
  "cat-influence": { file: "sov/cat-influence.svg" },
  // The six influences: the bar, the badges of who is under one.
  "inf-mercenaries": { file: "sov/inf-mercenaries.svg" },
  "inf-embargo": { file: "sov/inf-embargo.svg" },
  "inf-guerrilla": { file: "sov/inf-guerrilla.svg" },
  "inf-mobilization": { file: "sov/inf-mobilization.svg" },
  "inf-bounty": { file: "sov/inf-bounty.svg" },
  "inf-cyberattack": { file: "sov/inf-cyberattack.svg" },
} as const satisfies Record<string, IconSource>;

export type OfIconName = keyof typeof OF_ICONS;

/**
 * One of the game's icons, painted in the current text colour. Decorative
 * only: the control around it carries the accessible name.
 *
 * The element is a square box the icon always fills, so whatever centres the
 * box centres the icon. `size` sets that box; a stylesheet that wants another
 * size sets the element's width and height, and the icon follows.
 */
@customElement("of-icon")
export class OfIcon extends LitElement {
  @property()
  name!: OfIconName;

  @property({ type: Number })
  size: number = 16;

  private stopDa?: () => void;

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.stopDa = onDaChange(() => this.requestUpdate());
  }

  disconnectedCallback(): void {
    this.stopDa?.();
    super.disconnectedCallback();
  }

  /** SovNation draws icons larger than asked, never under 16px. Always an even
   *  number: buttons and lines have even heights too, so the middle falls on a
   *  whole pixel (see styles/da/lines.css). */
  private get px(): number {
    return Math.max(16, 2 * Math.ceil(this.size * 0.625 - 0.5));
  }

  render() {
    const icon: IconSource | undefined = OF_ICONS[this.name];
    if (icon === undefined) {
      return html``;
    }
    this.style.setProperty("--of-icon", `${this.px}px`);
    const src =
      "ui" in icon ? uiIconUrl(icon.ui) : assetUrl(`images/${icon.file}`);
    // The mask uses the file's alpha, so its fill colour does not matter.
    const mask = `url('${src}') center / contain no-repeat`;
    return html`<span
      aria-hidden="true"
      class="block size-full bg-current"
      style="mask:${mask}; -webkit-mask:${mask};"
    ></span>`;
  }
}
