import {
  Difficulty,
  Duos,
  type GameMapId,
  GameMapType,
  GameMode,
  HumansVsNations,
  Quads,
  Trios,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { MAX_BOTS, TeamCountConfig } from "@sovnation/engine-api/Schemas";
import {
  DOOMSDAY_CLOCK_SPEEDS,
  DoomsdayClockSpeed,
} from "@sovnation/engine-lib/game/DoomsdayClock";
import { LitElement, TemplateResult, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { DaFold } from "../sovnation/DaFold";
import { SOV_SIMPLE_MAP_PICKER } from "../sovnation/SovFeatures";
import "./Difficulties";
import "./DifficultyInfo";
import "./FluentSlider";
import "./OfIcon";
import { translateText } from "../Utils";
import "./map/MapPicker";
import type { MapPicker } from "./map/MapPicker";
import type { OfIconName } from "./OfIcon";

// The art directions draw the cards (styles/da/menus.css: .da-card).
const ACTIVE_CARD = "da-card is-sel";
// On/off cards (options, units, sliders) wear a quieter "on" than the
// single choices (map, difficulty, mode): many of them are on at once.
const ON_CARD = "da-card is-on";
const INACTIVE_CARD = "da-card";

const DISABLED_CARD = "w-full da-card is-disabled";

function cardClass(active: boolean, extra = "", onOff = false): string {
  const on = onOff ? ON_CARD : ACTIVE_CARD;
  return `w-full cursor-pointer ${extra} ${active ? on : INACTIVE_CARD}`;
}

const CARD_LABEL_CLASS =
  "text-xs uppercase font-bold tracking-wider leading-tight break-words hyphens-auto";

const DIFFICULTY_OPTIONS = Object.entries(Difficulty).filter(([key]) =>
  isNaN(Number(key)),
) as Array<[string, Difficulty]>;
const TEAM_COUNT_OPTIONS: TeamCountConfig[] = [
  2,
  3,
  4,
  5,
  6,
  7,
  Quads,
  Trios,
  Duos,
  HumansVsNations,
];

function stateTextClass(active: boolean): string {
  return active ? "text-white" : "text-white/60";
}

function renderTextCardButton(
  label: string,
  active: boolean,
  onClick: () => void,
  cardExtraClass: string,
): TemplateResult {
  return html`
    <button
      class="${cardClass(
        active,
        cardExtraClass,
        true,
      )} flex items-center justify-center"
      @click=${onClick}
    >
      <span class="${CARD_LABEL_CLASS} ${stateTextClass(active)}">
        ${label}
      </span>
    </button>
  `;
}

function renderSection(
  icon: OfIconName,
  colorClass: string,
  bgClass: string,
  titleKey: string,
  content: TemplateResult | TemplateResult[],
  sectionClass = "space-y-6",
  headerAction?: TemplateResult,
): TemplateResult {
  return html`
    <section class=${sectionClass}>
      ${renderSectionHeader(icon, colorClass, bgClass, titleKey, headerAction)}
      ${content}
    </section>
  `;
}

const unitOptions: { type: UnitType; translationKey: string }[] = [
  { type: UnitType.City, translationKey: "unit_type.city" },
  { type: UnitType.DefensePost, translationKey: "unit_type.defense_post" },
  { type: UnitType.Port, translationKey: "unit_type.port" },
  { type: UnitType.Warship, translationKey: "unit_type.warship" },
  { type: UnitType.TransportShip, translationKey: "unit_type.boat" },
  { type: UnitType.MissileSilo, translationKey: "unit_type.missile_silo" },
  { type: UnitType.SAMLauncher, translationKey: "unit_type.sam_launcher" },
  { type: UnitType.AtomBomb, translationKey: "unit_type.atom_bomb" },
  { type: UnitType.HydrogenBomb, translationKey: "unit_type.hydrogen_bomb" },
  { type: UnitType.MIRV, translationKey: "unit_type.mirv" },
  { type: UnitType.EmpMissile, translationKey: "unit_type.emp_missile" },
  {
    type: UnitType.MilitaryBridge,
    translationKey: "unit_type.military_bridge",
  },
  { type: UnitType.Factory, translationKey: "unit_type.factory" },
];

function renderSectionHeader(
  icon: OfIconName,
  colorClass: string,
  bgClass: string,
  titleKey: string,
  headerAction?: TemplateResult,
): TemplateResult {
  return html`
    <div
      class="sn-section-head flex items-center gap-4 pb-2 border-b border-white/10"
    >
      <div
        class="sn-section-icon w-8 h-8 rounded-lg flex items-center justify-center ${bgClass} ${colorClass}"
      >
        <of-icon name=${icon} size="16"></of-icon>
      </div>
      <h3 class="text-lg font-bold text-white uppercase tracking-wider">
        ${translateText(titleKey)}
      </h3>
      ${headerAction ? html`<div class="ml-auto">${headerAction}</div>` : null}
    </div>
  `;
}

export interface ToggleOptionConfig {
  labelKey: string;
  checked: boolean;
  hidden?: boolean;
  // When set, this toggle's card expands to a pace dropdown while it is checked.
  doomsdayClockSpeed?: DoomsdayClockSpeed;
}

export interface GameConfigSettingsData {
  map: {
    selected: GameMapId;
    useRandom: boolean;
    randomMapDivider?: boolean;
    showMedals?: boolean;
    mapWins?: Map<GameMapType, Set<Difficulty>>;
    // The map picker's Custom tab; no tab without it.
    customTab?: TemplateResult;
  };
  difficulty: {
    selected: Difficulty;
    /** No nation in the game: there is nothing to make harder. */
    disabled: boolean;
  };
  gameMode: {
    /** Everyone for themselves, with no choice to make. */
    hidden?: boolean;
    selected: GameMode;
  };
  teamCount: {
    selected: TeamCountConfig;
  };
  options: {
    bots: {
      value: number;
      labelKey: string;
      disabledKey: string;
    };
    nations?: {
      value: number;
      defaultValue?: number;
      labelKey: string;
      disabledKey: string;
      hidden?: boolean;
    };
    toggles: ToggleOptionConfig[];
    inputCards: TemplateResult[];
  };
  hostCheats?: {
    titleKey: string;
    visible: boolean;
    toggles: ToggleOptionConfig[];
    inputCards: TemplateResult[];
  };
  /** Left out: every unit stays in the game. */
  unitTypes?: {
    titleKey: string;
    disabledUnits: UnitType[];
  };
}

@customElement("game-config-settings")
export class GameConfigSettings extends LitElement {
  @property({ attribute: false }) settings?: GameConfigSettingsData;
  @property({ attribute: false }) sectionGapClass = "space-y-6";
  // Read-only settings (a publicly listed lobby). The Advanced toggle stays
  // usable so the settings can still be viewed.
  @property({ type: Boolean }) locked = false;
  @state() private mapSearchQuery = "";
  private readonly advanced = new DaFold(this, () =>
    this.querySelector("[data-advanced-settings]"),
  );

  createRenderRoot() {
    return this;
  }

  private emit<T>(name: string, detail: T) {
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private toggleAdvanced = () => this.advanced.toggle();

  private renderAdvancedToggle(): TemplateResult {
    const expanded = this.advanced.open;
    return html`<button
      type="button"
      aria-expanded=${expanded}
      data-advanced-settings-toggle
      @click=${this.toggleAdvanced}
      class="w-full flex items-center gap-3 px-4 py-3 rounded-xl border text-sm font-bold text-white uppercase tracking-wider transition-all duration-200 active:scale-[0.99] ${
        expanded ? ON_CARD : INACTIVE_CARD
      }"
    >
      <of-icon
        name="chevron-right"
        size="13"
        class="transition-transform duration-200 ${expanded ? "rotate-90" : ""}"
      ></of-icon>
      ${translateText("game_settings.advanced_settings")}
    </button>`;
  }

  private handleMapSearchInput = (event: Event) => {
    const input = event.target as HTMLInputElement;
    this.mapSearchQuery = input.value;
  };

  private clearMapSearch = () => {
    this.mapSearchQuery = "";
  };

  /**
   * Shows the map picker's Custom tab, for a custom map picked elsewhere (the
   * scenario browser): search results would hide it.
   */
  showCustomMap(): void {
    this.mapSearchQuery = "";
    this.querySelector<MapPicker>("map-picker")?.showCustomTab();
  }

  private handleSelectMap = (map: GameMapType) => {
    this.emit("map-selected", { map });
  };

  private handleSelectRandom = () => {
    this.emit("random-map-selected", {});
  };

  private handleDifficultySelect = (difficulty: Difficulty) => {
    this.emit("difficulty-selected", { difficulty });
  };

  private handleDoomsdayClockSpeedChange = (e: Event) => {
    const speed = (e.target as HTMLSelectElement).value as DoomsdayClockSpeed;
    this.emit("doomsday-clock-speed-selected", { speed });
  };

  private handleGameModeSelect = (mode: GameMode) => {
    this.emit("game-mode-selected", { mode });
  };

  private handleTeamCountSelect = (count: TeamCountConfig) => {
    this.emit("team-count-selected", { count });
  };

  private handleOptionToggle = (toggle: ToggleOptionConfig) => {
    this.emit("option-toggle-changed", {
      labelKey: toggle.labelKey,
      checked: !toggle.checked,
    });
  };

  private handleBotsChanged = (event: Event) => {
    const customEvent = event as CustomEvent<{ value: number }>;
    this.emit("bots-changed", customEvent.detail);
  };

  // The map's own countries at most: past them the engine makes up names.
  // 400 while they are not known yet.
  private maxNations(own: number | undefined): number {
    return own !== undefined && own > 0 ? own : 400;
  }

  private handleNationsChanged = (event: Event) => {
    const customEvent = event as CustomEvent<{ value: number }>;
    this.emit("nations-changed", customEvent.detail);
  };

  private handleHostCheatToggle = (toggle: ToggleOptionConfig) => {
    this.emit("host-cheat-toggle-changed", {
      labelKey: toggle.labelKey,
      checked: !toggle.checked,
    });
  };

  private handleUnitToggle = (unit: UnitType, checked: boolean) => {
    this.emit("unit-toggle-changed", { unit, checked });
  };

  private renderOptionToggle(toggle: ToggleOptionConfig): TemplateResult {
    if (toggle.hidden) return html``;

    if (toggle.doomsdayClockSpeed !== undefined) {
      return this.renderDoomsdayClockToggle(toggle);
    }

    return renderTextCardButton(
      translateText(toggle.labelKey),
      toggle.checked,
      () => this.handleOptionToggle(toggle),
      "p-4 text-center",
    );
  }

  // Same toggle card as the others, but when on it grows to hold the pace
  // dropdown. The card toggles on click; the dropdown stops propagation so
  // changing the pace doesn't flip the toggle.
  private renderDoomsdayClockToggle(
    toggle: ToggleOptionConfig,
  ): TemplateResult {
    const selected = toggle.doomsdayClockSpeed;
    return html`
      <div
        class="${cardClass(
          toggle.checked,
          // Centered label; when checked the dropdown is added below it so the
          // label shifts up and the dropdown is reachable.
          "p-4 flex flex-col items-center justify-center gap-2 text-center",
          true,
        )}"
        @click=${() => this.handleOptionToggle(toggle)}
      >
        <span class="${CARD_LABEL_CLASS} ${stateTextClass(toggle.checked)}">
          ${translateText(toggle.labelKey)}
        </span>
        ${
          toggle.checked
            ? html`
                <select
                  class="bg-white/10 border border-white/20 rounded-lg px-2 py-1 text-white text-xs"
                  @click=${(e: Event) => e.stopPropagation()}
                  @change=${this.handleDoomsdayClockSpeedChange}
                >
                  ${DOOMSDAY_CLOCK_SPEEDS.map(
                    (speed) => html`
                      <option value=${speed} ?selected=${selected === speed}>
                        ${translateText(`doomsday_clock_speed.${speed}`)}
                      </option>
                    `,
                  )}
                </select>
              `
            : nothing
        }
      </div>
    `;
  }

  private renderUnitTypeOptions(disabledUnits: UnitType[]): TemplateResult[] {
    return unitOptions.map(({ type, translationKey }) => {
      const isEnabled = !disabledUnits.includes(type);
      return html`
        <button
          class="${cardClass(isEnabled, "p-4 text-center", true)}"
          aria-pressed=${isEnabled}
          @click=${() => this.handleUnitToggle(type, isEnabled)}
        >
          <span class="${CARD_LABEL_CLASS} ${stateTextClass(isEnabled)}">
            ${translateText(translationKey)}
          </span>
        </button>
      `;
    });
  }

  private renderMapSearchInput(): TemplateResult {
    // One map for now: nothing to search (the field stays for the Custom tab).
    return html`<div class="relative ${SOV_SIMPLE_MAP_PICKER ? "hidden" : ""}">
      <input
        type="text"
        placeholder="${translateText("map_component.search_maps")}"
        .value=${this.mapSearchQuery}
        @input=${this.handleMapSearchInput}
        class="w-48 px-3 py-1.5 pl-8 pr-7 rounded-lg text-sm bg-transparent border border-white/10 text-white placeholder-white/40 focus:outline-none focus:border-malibu-blue/50 transition-all"
      />
      <of-icon
        name="search"
        class="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40"
      ></of-icon>
      ${
        this.mapSearchQuery
          ? html`<button
              type="button"
              @click=${this.clearMapSearch}
              class="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded-full text-white/40 hover:text-white hover:bg-white/10 transition-all"
            >
              <of-icon name="close" class="w-3 h-3"></of-icon>
            </button>`
          : null
      }
    </div>`;
  }

  render() {
    if (!this.settings) return nothing;
    const settings = this.settings;
    const lockedClass = `${this.sectionGapClass} ${this.locked ? "opacity-60" : ""}`;

    return html`
      <div class=${this.sectionGapClass}>
        <div class=${lockedClass} ?inert=${this.locked}>
          ${renderSection(
            "map",
            "text-aquarius",
            "bg-malibu-blue/20",
            "map.map",
            html`<map-picker
              .selectedMap=${settings.map.selected}
              .useRandomMap=${settings.map.useRandom}
              .randomMapDivider=${settings.map.randomMapDivider ?? false}
              .showMedals=${settings.map.showMedals ?? false}
              .mapWins=${settings.map.mapWins ?? new Map()}
              .onSelectMap=${this.handleSelectMap}
              .onSelectRandom=${this.handleSelectRandom}
              .customTab=${settings.map.customTab}
              .searchQuery=${this.mapSearchQuery}
            ></map-picker>`,
            undefined,
            this.renderMapSearchInput(),
          )}
          ${renderSection(
            "gauge",
            "text-green-400",
            "bg-green-500/20",
            "difficulty.difficulty",
            html`
              ${
                settings.difficulty.disabled
                  ? html`<p class="sn-why mb-3" role="status">
                      <of-icon name="info" size="14"></of-icon>
                      ${translateText("difficulty.no_nations")}
                    </p>`
                  : nothing
              }
              <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
                ${DIFFICULTY_OPTIONS.map(([key, value]) => {
                  const isSelected = settings.difficulty.selected === value;
                  const isDisabled = settings.difficulty.disabled;
                  return html`
                    <div
                      class="group/difficulty-card relative"
                      title=${
                        isDisabled
                          ? translateText("difficulty.no_nations")
                          : nothing
                      }
                    >
                      <button
                        ?disabled=${isDisabled}
                        @click=${() =>
                          !isDisabled &&
                          this.handleDifficultySelect(value as Difficulty)}
                        class="${
                          isDisabled
                            ? `${DISABLED_CARD} flex flex-col items-center p-4 gap-3 h-full`
                            : cardClass(
                                isSelected,
                                "flex flex-col items-center p-4 gap-3 h-full",
                              )
                        }"
                      >
                        <difficulty-display
                          .difficultyKey=${key}
                          class="transform scale-125 origin-center"
                        ></difficulty-display>
                        <span
                          class="${CARD_LABEL_CLASS} text-center mt-1 text-white"
                        >
                          ${translateText(`difficulty.${key.toLowerCase()}`)}
                        </span>
                        <difficulty-info
                          .difficultyKey=${key}
                        ></difficulty-info>
                      </button>
                    </div>
                  `;
                })}
              </div>
            `,
          )}
          ${
            settings.gameMode.hidden
              ? nothing
              : renderSection(
                  "team",
                  "text-purple-400",
                  "bg-purple-500/20",
                  "host_modal.mode",
                  html`
                    <div class="grid grid-cols-2 gap-4">
                      ${[GameMode.FFA, GameMode.Team].map((mode) => {
                        const isSelected = settings.gameMode.selected === mode;
                        return html`
                          <button
                            class="${cardClass(isSelected, "py-6 text-center")}"
                            @click=${() => this.handleGameModeSelect(mode)}
                          >
                            <span
                              class="text-sm font-bold text-white uppercase tracking-widest"
                            >
                              ${
                                mode === GameMode.FFA
                                  ? translateText("game_mode.ffa")
                                  : translateText("game_mode.teams")
                              }
                            </span>
                          </button>
                        `;
                      })}
                    </div>
                  `,
                )
          }
          ${
            settings.gameMode.selected === GameMode.FFA
              ? nothing
              : html`
                  <section class="space-y-6">
                    <div
                      class="text-xs font-bold text-white/40 uppercase tracking-widest mb-4 pl-2"
                    >
                      ${translateText("host_modal.team_count")}
                    </div>
                    <div class="grid grid-cols-2 md:grid-cols-5 gap-3">
                      ${TEAM_COUNT_OPTIONS.map((o) => {
                        const isSelected = settings.teamCount.selected === o;
                        return html`
                          <button
                            class="${cardClass(
                              isSelected,
                              "px-4 py-3 text-center",
                            )}"
                            @click=${() => this.handleTeamCountSelect(o)}
                          >
                            <span class="${CARD_LABEL_CLASS} text-white">
                              ${
                                typeof o === "string"
                                  ? o === HumansVsNations
                                    ? translateText("public_lobby.teams_hvn")
                                    : translateText(`host_modal.teams_${o}`)
                                  : translateText("public_lobby.teams", {
                                      num: o,
                                    })
                              }
                            </span>
                          </button>
                        `;
                      })}
                    </div>
                  </section>
                `
          }
        </div>
        ${this.renderAdvancedToggle()}
        ${
          this.advanced.shown
            ? html`<div
                data-advanced-settings
                class="da-fold ${lockedClass}"
                ?inert=${this.locked || !this.advanced.open}
              >
                <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div
                    class="col-span-2 rounded-xl p-4 flex flex-col justify-center border transition-all duration-200 ${
                      settings.options.bots.value > 0 ? ON_CARD : INACTIVE_CARD
                    }"
                  >
                    <fluent-slider
                      min="0"
                      max=${MAX_BOTS}
                      step="1"
                      .value=${settings.options.bots.value}
                      labelKey=${settings.options.bots.labelKey}
                      disabledKey=${settings.options.bots.disabledKey}
                      @value-changed=${this.handleBotsChanged}
                    ></fluent-slider>
                    <div role="status" aria-live="polite">
                      ${
                        settings.options.bots.value > 400
                          ? html`<p
                              class="mt-2 text-xs text-amber-300 text-center"
                            >
                              ${translateText("game_settings.bots_high_warning")}
                            </p>`
                          : nothing
                      }
                    </div>
                  </div>

                  ${
                    settings.options.nations && !settings.options.nations.hidden
                      ? html`<div
                          class="col-span-2 rounded-xl p-4 flex flex-col justify-center border transition-all duration-200 ${
                            settings.options.nations.value > 0
                              ? ON_CARD
                              : INACTIVE_CARD
                          }"
                        >
                          <fluent-slider
                            min="0"
                            max=${this.maxNations(settings.options.nations.defaultValue)}
                            step="1"
                            .value=${settings.options.nations.value}
                            .defaultValue=${settings.options.nations.defaultValue}
                            defaultLabelKey="common.map_default"
                            labelKey=${settings.options.nations.labelKey}
                            disabledKey=${settings.options.nations.disabledKey}
                            @value-changed=${this.handleNationsChanged}
                          ></fluent-slider>
                        </div>`
                      : nothing
                  }
                  ${settings.options.toggles.map((toggle) =>
                    this.renderOptionToggle(toggle),
                  )}
                  ${settings.options.inputCards}
                </div>
                ${
                  settings.hostCheats?.visible
                    ? renderSection(
                        "build",
                        "text-yellow-400",
                        "bg-yellow-500/20",
                        settings.hostCheats.titleKey,
                        html`
                          <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
                            ${settings.hostCheats.toggles.map((toggle) =>
                              renderTextCardButton(
                                translateText(toggle.labelKey),
                                toggle.checked,
                                () => this.handleHostCheatToggle(toggle),
                                "p-4 text-center",
                              ),
                            )}
                            ${settings.hostCheats.inputCards}
                          </div>
                        `,
                      )
                    : nothing
                }
                ${
                  settings.unitTypes === undefined
                    ? nothing
                    : renderSection(
                        "columns",
                        "text-teal-400",
                        "bg-teal-500/20",
                        settings.unitTypes.titleKey,
                        html`
                          <div
                            class="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4"
                          >
                            ${this.renderUnitTypeOptions(settings.unitTypes.disabledUnits)}
                          </div>
                        `,
                        "space-y-6 pb-6",
                      )
                }
              </div>`
            : nothing
        }
      </div>
    `;
  }
}
