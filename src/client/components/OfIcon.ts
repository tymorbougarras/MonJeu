import { assetUrl } from "@sovnation/shared/AssetUrls";
import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";

interface IconFile {
  file: string;
  /** Drawn as an <img> to keep its colours; other icons take currentColor. */
  multicolor?: boolean;
  /** A 4:5 file whose art is its top square. */
  crop?: boolean;
}

export const OF_ICONS = {
  close: { file: "XIcon.svg", crop: true },
  back: { file: "BackIconWhite.svg" },
  check: { file: "CheckIconWhite.svg" },
  focus: { file: "FocusIconWhite.svg" },
  "chevron-right": { file: "ChevronRightIconWhite.svg" },
  plus: { file: "PlusIconWhite.svg" },
  minus: { file: "MinusIconWhite.svg" },
  hourglass: { file: "HourglassIconWhite.svg" },
  settings: { file: "SettingIconWhite.svg" },
  graphics: { file: "MonitorIconWhite.svg" },
  terrain: { file: "TreeIconWhite.svg" },
  debug: { file: "BugIconWhite.svg" },
  save: { file: "SaveIconWhite.svg" },
  exit: { file: "ExitIconWhite.svg" },
  share: { file: "ShareIconWhite.svg" },
  land: { file: "ClaimIcon.svg" },
  leaderboard: { file: "LeaderboardIconSolidWhite.svg" },
  team: { file: "TeamIconSolidWhite.svg" },
  "leaderboard-outline": { file: "LeaderboardIconRegularWhite.svg" },
  "team-outline": { file: "TeamIconRegularWhite.svg" },
  columns: { file: "ColumnsIconWhite.svg" },
  clan: { file: "GuildIconWhite.svg" },
  player: { file: "ProfileIcon.svg" },
  "player-type": { file: "PlayerTypeIconWhite.svg" },
  gold: { file: "GoldCoinIcon.svg", multicolor: true },
  troops: { file: "SoldierIcon.svg" },
  max: { file: "UpperLimitIcon.svg" },
  traitor: { file: "TraitorIcon.svg" },
  trade: { file: "TradingIconWhite.svg" },
  embargo: { file: "StopIconWhite.svg" },
  disconnected: { file: "DisconnectedIcon.svg" },
  alliance: { file: "AllianceIconWhite.svg" },
  "alliance-request": { file: "AllianceRequestWhiteIcon.svg" },
  "break-alliance": { file: "TraitorIconWhite.svg" },
  chat: { file: "ChatIconWhite.svg" },
  emoji: { file: "EmojiIconWhite.svg" },
  target: { file: "TargetIconWhite.svg" },
  "donate-troops": { file: "DonateTroopIconWhite.svg" },
  "donate-gold": { file: "DonateGoldIconWhite.svg" },
  report: { file: "SirenIconWhite.svg" },
  shield: { file: "ShieldIconWhite.svg" },
  nation: { file: "CityIconWhite.svg" },
  tribe: { file: "SwordIconWhite.svg" },
  swap: { file: "SwapIconWhite.svg" },
  sword: { file: "SwordIconWhite.svg" },
  explosion: { file: "ExplosionIconWhite.svg" },
  info: { file: "InfoIconRegularWhite.svg" },
  warning: { file: "WarningIconWhite.svg" },
  lock: { file: "LockIconWhite.svg" },
  city: { file: "CityIconWhite.svg" },
  factory: { file: "FactoryIconWhite.svg" },
  port: { file: "PortIcon.svg" },
  "missile-silo": { file: "MissileSiloIconWhite.svg" },
  "sam-launcher": { file: "SamLauncherIconWhite.svg" },
  warship: { file: "BattleshipIconWhite.svg" },
  "trade-ship": { file: "TradeShipIconWhite.svg" },
  boat: { file: "BoatIconWhite.svg" },
  "atom-bomb": { file: "NukeIconWhite.svg" },
  "hydrogen-bomb": { file: "MushroomCloudIconWhite.svg" },
  mirv: { file: "MIRVIcon.svg" },
  // SovNation (scripts/sovnation/icons_v2.py)
  farm: { file: "sov/farm.svg" },
  airport: { file: "sov/airport.svg" },
  carrier: { file: "sov/carrier.svg" },
  submarine: { file: "sov/submarine.svg" },
  "coastal-battery": { file: "sov/coastal-battery.svg" },
  airlift: { file: "sov/airlift.svg" },
  "fleet-order": { file: "sov/fleet-order.svg" },
  army: { file: "sov/army.svg" },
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
} as const satisfies Record<string, IconFile>;

export type OfIconName = keyof typeof OF_ICONS;

/**
 * One of the game's icons, painted in the current text colour. Decorative
 * only: the control around it carries the accessible name.
 */
@customElement("of-icon")
export class OfIcon extends LitElement {
  @property()
  name!: OfIconName;

  @property({ type: Number })
  size: number = 16;

  createRenderRoot() {
    return this;
  }

  /**
   * SovNation draws every icon larger than asked, never under 20px: the
   * pixel icons must read at a glance.
   */
  private get px(): number {
    return Math.max(20, Math.round(this.size * 1.4));
  }

  render() {
    const px = this.px;
    const icon: IconFile | undefined = OF_ICONS[this.name];
    if (icon === undefined) {
      return html``;
    }
    const src = assetUrl(`images/${icon.file}`);
    if (icon.multicolor) {
      return html`<img
        src=${src}
        width=${px}
        height=${px}
        alt=""
        aria-hidden="true"
        draggable="false"
        class="block"
      />`;
    }
    // The mask uses the file's alpha, so its fill colour does not matter. A
    // cropped file is sized to the box's width, so what is under its top
    // square falls below the box.
    const mask = `url('${src}') ${icon.crop ? "top / 100% 125%" : "center / contain"} no-repeat`;
    return html`<span
      aria-hidden="true"
      class="block bg-current"
      style="width:${px}px; height:${px}px; mask:${mask}; -webkit-mask:${mask};"
    ></span>`;
  }
}
