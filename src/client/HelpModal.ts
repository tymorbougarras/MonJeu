import { WIN_LEAD_TENTHS } from "@sovnation/engine-lib/configuration/Config";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  CARRIER_WAIT_SHARE,
  ENDGAME_MINUTE,
  ENDGAME_URANIUM_MINUTE,
  PEACE_TICKS,
  PREY_FROM_MINUTE,
  SILO_RELOAD_SECONDS,
  SPAWN_PROTECTION_SECONDS,
  TRADE_SHIP_CAP,
} from "@sovnation/engine-lib/game/Balance";
import { BLOCKADE_SHIPS } from "@sovnation/engine-lib/game/Blockade";
import { EMP_OFF_TICKS, EMP_RANGE } from "@sovnation/engine-lib/game/EmpRules";
import { FOOT_SPAN } from "@sovnation/engine-lib/game/FootWays";
import { HARVEST_GOLD } from "@sovnation/engine-lib/game/Harvest";
import {
  INFLUENCE_TICKS,
  LOST_LAND_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import {
  ASSAULT_PLANES,
  BOMBER_RANGE,
  LANDING_BOATS,
  STRIKE_KNOCKOUT_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import {
  SOLO_FINALE_MINUTE,
  SOLO_WIN_THRESHOLD_TENTHS,
} from "@sovnation/shared/SovRules";
import { html, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import {
  formatKeyForDisplay,
  textDirection,
  translateText,
} from "../client/Utils";
import { BaseModal } from "./components/BaseModal";
import "./components/OfIcon";
import type { OfIconName } from "./components/OfIcon";
import { modalHeader } from "./components/ui/ModalHeader";
import { BUILD_CATEGORIES, menuLines } from "./hud/BuildCategories";
import { KeyboardLayoutController } from "./KeyboardLayout";
import { KEYBOARD_DETECTED_EVENT, Platform } from "./Platform";
import { TroubleshootingModal } from "./TroubleshootingModal";
import { UserSettings } from "./UserSettings";

/**
 * SovNation's help: the whole game on one page, in the order a player meets
 * it, with the figures read from the rules. OpenFront's page explained its own
 * screens with pictures that are not ours.
 */
@customElement("help-modal")
export class HelpModal extends BaseModal {
  protected routerName = "help";

  @state() private keybinds: Record<string, string> = this.getKeybinds();
  private keyboardLayout = new KeyboardLayoutController(this);

  private handleKeyboardDetected = () => {
    this.requestUpdate();
  };

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener(
      KEYBOARD_DETECTED_EVENT,
      this.handleKeyboardDetected,
    );
  }

  disconnectedCallback() {
    window.removeEventListener(
      KEYBOARD_DETECTED_EVENT,
      this.handleKeyboardDetected,
    );
    super.disconnectedCallback();
  }

  private getKeybinds(): Record<string, string> {
    return new UserSettings().keybinds(Platform.isMac);
  }

  private getKeyLabel(code: string): string {
    return formatKeyForDisplay(code ?? "", this.keyboardLayout.map);
  }

  private renderKey(code: string) {
    const label = this.getKeyLabel(code);
    // Key names stay left-to-right even inside RTL locales so the badges
    // (and combos like "Shift + click") never scramble.
    return html`<span dir="ltr" class="da-key da-help-key mx-0.5"
      >${label}</span
    >`;
  }

  /** A key with its modifier ("Shift+KeyR"). */
  private renderCombo(code: string) {
    return (code ?? "")
      .split("+")
      .map((part) => this.renderKey(part === "Shift" ? "ShiftLeft" : part));
  }

  protected renderHeaderSlot() {
    return modalHeader({
      title: translateText("main.help"),
      onBack: () => this.close(),
      ariaLabel: translateText("common.back"),
    });
  }

  protected renderBody() {
    return html`
      <div dir=${textDirection()} class="sov-help">
        <p class="sov-help-intro">${translateText("help_modal.intro")}</p>
        <div class="sov-help-tutorial">
          <div>
            <h3>${translateText("help_modal.tutorial_title")}</h3>
            <p>${translateText("help_modal.tutorial_desc")}</p>
          </div>
          <button
            class="da-btn is-pri"
            @click=${() =>
              document.dispatchEvent(new CustomEvent("start-tutorial"))}
          >
            ${translateText("help_modal.in_game_tutorial_start")}
          </button>
        </div>
        <div class="sov-help-grid">
          ${this.renderRules()} ${this.renderBuild()} ${this.renderHotkeys()}
          ${this.renderTroubleshooting()}
        </div>
      </div>
    `;
  }

  /** A chapter: its title, then its lines. */
  private chapter(
    key: string,
    icon: OfIconName,
    lines: TemplateResult[] | string[],
    numbered = false,
  ) {
    const items = lines.map((line) => html`<li>${line}</li>`);
    return html`<section class="sov-help-chapter">
      <h3><of-icon name=${icon}></of-icon>${this.say(`${key}.title`)}</h3>
      ${
        numbered
          ? html`<ol>
              ${items}
            </ol>`
          : html`<ul>
              ${items}
            </ul>`
      }
    </section>`;
  }

  private say(key: string, params: Record<string, string | number> = {}) {
    return translateText(`help_modal.${key}`, params);
  }

  /** The rules, in the order a game meets them. Figures come from the rules. */
  private renderRules() {
    const key = (action: string) => this.getKeyLabel(this.keybinds[action]);
    return html`
      ${this.chapter("goal", "target", [
        this.say("goal.win", {
          pct: SOLO_WIN_THRESHOLD_TENTHS / 10,
          lead: WIN_LEAD_TENTHS / 10,
        }),
        this.say("goal.finale", { minute: SOLO_FINALE_MINUTE }),
        this.say("goal.lose"),
      ])}
      ${this.chapter(
        "start",
        "land",
        [
          this.say("start.spawn"),
          this.say("start.land", { truce: SPAWN_PROTECTION_SECONDS }),
          this.say("start.build"),
          this.say("start.look"),
          this.say("start.attack"),
        ],
        true,
      )}
      ${this.chapter("army", "army", [
        this.say("army.shade"),
        this.say("army.attack"),
        this.say("army.defend"),
        `${this.say("army.g", { key: key("groundAttack") })} ${this.say(
          "army.h",
          { key: key("spreadArmy") },
        )}`,
        this.say("army.boat", { key: key("boatAttack") }),
      ])}
      ${this.chapter("gold", "gold", [
        this.say("gold.land"),
        this.say("gold.trade", { ships: TRADE_SHIP_CAP }),
        this.say("gold.full"),
        this.say("gold.price"),
      ])}
      ${this.chapter("seasons", "snowflake", [
        this.say("seasons.year", { minutes: YEAR_TICKS / 600 }),
        this.say("seasons.ice", { tiles: FOOT_SPAN + 1 }),
        this.say("seasons.open"),
        this.say("seasons.ground"),
        this.say("seasons.monsoon"),
        this.say("seasons.harvest", { gold: renderNumber(HARVEST_GOLD) }),
        this.say("seasons.weather"),
      ])}
      ${this.chapter("nations", "nation", [
        this.say("nations.moods"),
        this.say("nations.peace", { minutes: PEACE_TICKS / 600 }),
        this.say("nations.peace_when"),
        this.say("nations.powers"),
        this.say("nations.idle", { minute: PREY_FROM_MINUTE }),
      ])}
      ${this.chapter("sea", "warship", [
        this.say("sea.triangle"),
        this.say("sea.move", { key: key("selectAllWarships") }),
        this.say("sea.continent"),
        this.say("sea.blockade", { ships: BLOCKADE_SHIPS }),
        this.say("sea.orders", { key: key("operations") }),
      ])}
      ${this.chapter("strikes", "carrier", [
        this.say("strikes.landing", { boats: LANDING_BOATS }),
        this.say("strikes.assault", { planes: ASSAULT_PLANES }),
        this.say("strikes.missiles", { seconds: STRIKE_KNOCKOUT_TICKS / 10 }),
        this.say("strikes.bombers", { range: BOMBER_RANGE }),
        this.say("strikes.guard"),
      ])}
      ${this.chapter("bombs", "atom-bomb", [
        this.say("bombs.silo", { seconds: SILO_RELOAD_SECONDS }),
        this.say("bombs.use"),
        this.say("bombs.own"),
        this.say("bombs.sam", { minute: ENDGAME_MINUTE }),
        this.say("bombs.emp", {
          range: EMP_RANGE,
          seconds: EMP_OFF_TICKS / 10,
        }),
      ])}
      ${this.chapter("influence", "cat-influence", [
        this.say("influence.secret"),
        this.say("influence.bounty"),
        this.say("influence.home", {
          levy: INFLUENCE_TICKS.mobilization / 10,
          minutes: LOST_LAND_TICKS / 600,
        }),
        this.say("influence.attack", {
          seconds: INFLUENCE_TICKS.cyberattack / 10,
        }),
        this.say("influence.guard"),
      ])}
    `;
  }

  /** Everything the build bar sells, with its two keys and its use. */
  private renderBuild() {
    const kbd = (n: number) => html`<kbd>${n}</kbd>`;
    return html`<section class="sov-help-chapter is-wide">
      <h3><of-icon name="cat-economy"></of-icon>${this.say("build.title")}</h3>
      <p>${this.say("build.rule", { a: 1, b: 1 })}</p>
      <p>
        ${this.say("build.late", {
          minute: ENDGAME_MINUTE,
          uranium: ENDGAME_URANIUM_MINUTE,
          carrier: Math.round(ENDGAME_MINUTE * CARRIER_WAIT_SHARE),
        })}
      </p>
      <div class="sov-help-build">
        ${BUILD_CATEGORIES.map(
          (category, i) =>
            html`<h4>${translateText(`build_category.${category.key}`)}</h4>
              ${menuLines(category).map(
                (line, j) =>
                  html`<div>
                    <span class="sov-help-keys">${kbd(i + 1)}${kbd(j + 1)}</span
                    ><of-icon name=${line.icon}></of-icon>
                    <p><b>${line.name}</b> ${line.desc}</p>
                  </div>`,
              )}`,
        )}
      </div>
    </section>`;
  }

  private renderHotkeys() {
    const hide = Platform.isTouch && !Platform.hasKeyboard;
    const k = this.keybinds;
    const click = html`<span class="sov-help-mouse"
      >${this.say("keys.click")}</span
    >`;
    const rows: [string, unknown][] = [
      ["attack", click],
      [
        "menu",
        html`<span class="sov-help-mouse">${this.say("keys.right")}</span>`,
      ],
      ["g", this.renderKey(k.groundAttack)],
      ["h", this.renderKey(k.spreadArmy)],
      ["b", this.renderKey(k.boatAttack)],
      [
        "ratio",
        html`${this.renderKey(k.attackRatioDown)}${this.renderKey(
          k.attackRatioUp,
        )}`,
      ],
      ["build", html`${this.renderKey("Digit1")}${this.renderKey("Digit1")}`],
      ["operations", this.renderKey(k.operations)],
      ["ships", this.renderKey(k.selectAllWarships)],
      [
        "box",
        html`${this.renderKey(k.boxSelectWarships)}<span class="sov-help-mouse"
            >${this.say("keys.drag")}</span
          >`,
      ],
      ["back", this.renderCombo(k.retaliateAttack)],
      ["center", this.renderKey(k.centerCamera)],
      [
        "move",
        html`${this.renderKey(k.moveUp)}${this.renderKey(
          k.moveLeft,
        )}${this.renderKey(k.moveDown)}${this.renderKey(k.moveRight)}`,
      ],
      ["zoom", html`${this.renderKey(k.zoomOut)}${this.renderKey(k.zoomIn)}`],
      ["pause", this.renderKey(k.pauseGame)],
      [
        "speed",
        html`${this.renderKey(k.gameSpeedDown)}${this.renderKey(k.gameSpeedUp)}`,
      ],
      ["view", this.renderKey(k.toggleView)],
      ["esc", this.renderKey("Escape")],
    ];
    return html`<section class="sov-help-chapter is-wide">
      <h3 id="help-hotkeys-heading" ?hidden=${hide}>
        <of-icon name="settings"></of-icon>${this.say("hotkeys")}
      </h3>
      <dl id="help-hotkeys-content" class="sov-help-hotkeys" ?hidden=${hide}>
        ${rows.map(
          ([key, keys]) =>
            html`<div>
              <dt>${keys}</dt>
              <dd>${this.say(`keys.${key}`)}</dd>
            </div>`,
        )}
      </dl>
    </section>`;
  }

  private renderTroubleshooting() {
    return html`<section class="sov-help-chapter is-wide">
      <h3><of-icon name="warning"></of-icon>${this.say("trouble.title")}</h3>
      <p>${this.say("troubleshooting_desc")}</p>
      <button
        id="troubleshooting-button"
        class="da-btn w-full sm:w-fit max-w-full text-sm sm:text-xs whitespace-normal break-words"
        data-page="page-troubleshooting"
        @click=${this.openTroubleshooting}
      >
        <span>${translateText("main.go_to_troubleshooting")}</span>
      </button>
    </section>`;
  }

  openTroubleshooting() {
    const troubleshootingModal = document.querySelector(
      "troubleshooting-modal",
    ) as TroubleshootingModal;
    if (
      !troubleshootingModal ||
      !(troubleshootingModal instanceof TroubleshootingModal)
    ) {
      console.warn("Troubleshooting modal element not found");
      return;
    }
    troubleshootingModal.open();
  }

  protected onOpen(): void {
    this.keybinds = this.getKeybinds();
  }
}
