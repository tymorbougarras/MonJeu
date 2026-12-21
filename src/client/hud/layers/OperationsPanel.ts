import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import {
  AIRLIFT_RANGE,
  AIRLIFT_TROOPS_PER_LEVEL,
} from "@sovnation/engine-lib/game/Airlift";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { SpreadArmyEvent } from "../../InputHandler";
import { GoToPlayerEvent } from "../../TransformHandler";
import {
  DEFAULT_FLEET_ORDER,
  FleetKind,
  FleetOrder,
  UIState,
} from "../../UIState";
import { translateText } from "../../Utils";
import { GameView } from "../../view";
import { BuildBarChangedEvent, FLEET_KIND_TYPES } from "../BuildCategories";
import { compactHud, onCompactHud } from "./lib/compactHud";
import { smoothFold } from "./lib/ghostLeave";

const FLEET_KINDS: FleetKind[] = ["warships", "carriers", "submarines", "all"];
const FLEET_PERCENTS = [25, 50, 75, 100] as const;

/** The airlift's numbers, from the rules themselves. */
const AIRLIFT_FACTS = {
  cap: renderTroops(AIRLIFT_TROOPS_PER_LEVEL),
  range: AIRLIFT_RANGE,
};

/** Which order the panel has armed: the next click on the map carries it. */
type Armed = "march" | "airlift" | "fleet" | null;

/**
 * SovNation "Opérations": everything that moves forces you already have,
 * kept apart from what you buy. On the right edge of the map:
 *  - the troops at rest and on the march;
 *  - move the whole army (hold G, or click here then on the map);
 *  - spread the whole army evenly on the borders (H);
 *  - airlift and fleet orders (pick the ships and their share first);
 *  - find me: back to my country, like a maps app.
 */
@customElement("operations-panel")
export class OperationsPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;

  @state() private open = !compactHud();
  /** Bumped a few times a second: troops and units change every tick. */
  @state() private rev = 0;
  private ticks = 0;

  createRenderRoot() {
    return this;
  }

  init() {
    this.eventBus?.on(BuildBarChangedEvent, () => this.requestUpdate());
    onCompactHud(() => (this.open = false));
  }

  /** My troops on the march (the living army), from the last field step. */
  private marching = 0;

  tick() {
    this.ticks++;
    const steps =
      this.game?.updatesSinceLastTick()?.[GameUpdateType.ArmyField] ?? [];
    const myID = this.game?.myPlayer()?.smallID();
    for (const u of steps) {
      this.marching = 0;
      for (let i = 0; i + 1 < u.marching.length; i += 2) {
        if (u.marching[i] === myID) this.marching = u.marching[i + 1];
      }
    }
    // The bar comes with your country and leaves with it, on that very tick: a
    // resumed game opens paused, so the next one may be a long time coming.
    const present = this.me() !== null;
    if (this.ticks % 4 === 0 || present !== this.present) this.rev++;
    this.present = present;
  }

  /** Whether there was a country to order at the last tick. */
  private present = false;

  private me() {
    const me = this.game?.myPlayer();
    return me !== null && me !== undefined && me.isAlive() ? me : null;
  }

  private armed(): Armed {
    const ui = this.uiState;
    if (ui?.marchArmed) return "march";
    if (ui?.airliftArmed) return "airlift";
    if (ui?.fleetArmed) return "fleet";
    return null;
  }

  private arm(kind: Armed) {
    const ui = this.uiState;
    const next = this.armed() === kind ? null : kind;
    ui.marchArmed = next === "march";
    ui.airliftArmed = next === "airlift";
    ui.fleetArmed = next === "fleet";
    if (next === "fleet") ui.fleetOrder ??= { ...DEFAULT_FLEET_ORDER };
    if (next !== null) ui.ghostStructure = null;
    this.eventBus.emit(new BuildBarChangedEvent());
    this.requestUpdate();
  }

  private holdBorders() {
    const me = this.me();
    if (me === null) return;
    // Exactly like the key H (the whole army, the banner, G let go).
    if (me.troops() < 1) return;
    this.eventBus.emit(new SpreadArmyEvent());
  }

  private findMe() {
    const me = this.game?.myPlayer();
    if (me === null || me === undefined) return;
    this.eventBus.emit(new GoToPlayerEvent(me));
  }

  private count(types: readonly UnitType[]): number {
    const me = this.me();
    if (me === null) return 0;
    return me.units(...types).length;
  }

  private setFleet(change: Partial<FleetOrder>) {
    this.uiState.fleetOrder = {
      ...(this.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER),
      ...change,
    };
    this.requestUpdate();
  }

  private button(
    icon: OfIconName,
    label: string,
    hint: string,
    onClick: () => void,
    opts: { pressed?: boolean; disabled?: boolean; key?: string } = {},
  ) {
    return html`<button
      type="button"
      class="ops-btn ${opts.pressed ? "is-armed" : ""}"
      aria-pressed=${opts.pressed ? "true" : "false"}
      ?disabled=${opts.disabled === true}
      aria-label=${`${label}. ${hint}`}
      @click=${(e: MouseEvent) => {
        // Space and the letters must stay the game's after a mouse click.
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
        onClick();
      }}
    >
      <of-icon name=${icon} size="22" class="ops-icon"></of-icon>
      <span class="ops-label">${label}</span>
      ${opts.key ? html`<kbd class="ops-key">${opts.key}</kbd>` : nothing}
      <!-- What to do, at once and in the game's own look: the browser's
           tooltip came a second late, when it came. -->
      <span class="ops-tip" aria-hidden="true"><b>${label}</b>${hint}</span>
    </button>`;
  }

  updated() {
    // The armed order's cursor over the map (hud.css, "armed orders").
    const armed = this.armed();
    const body = document.body.classList;
    body.toggle("sov-armed-march", armed === "march");
    body.toggle("sov-armed-airlift", armed === "airlift");
    body.toggle("sov-armed-fleet", armed === "fleet");
  }

  render() {
    if (!this.game || !this.uiState) return html``;
    const me = this.me();
    // Before you spawn and once you are out, there is nothing to order (the
    // panel is a row of the bottom bar from lg, which would stay up empty).
    if (me === null) return html``;
    const armed = this.armed();
    const pool = me?.troops() ?? 0;
    const marching = Math.min(pool, this.marching);
    const resting = pool - marching;
    const hasAirBase =
      this.count([UnitType.Airport, UnitType.AircraftCarrier]) > 0;
    const ships = this.count(FLEET_KIND_TYPES.all);
    const order = this.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER;

    return html`
      <div class="ops-column">
        <button
          type="button"
          class="ops-locate"
          title=${translateText("operations.find_me_hint")}
          aria-label=${translateText("operations.find_me")}
          @click=${() => this.findMe()}
        >
          <of-icon name="focus" size="22"></of-icon>
        </button>
        <section class="ops-panel hud-panel ${this.open ? "" : "is-closed"}">
          <button
            type="button"
            class="ops-head"
            aria-expanded=${this.open ? "true" : "false"}
            @click=${(e: Event) => {
              const next = !this.open;
              void smoothFold(
                this,
                (e.currentTarget as Element).closest(".ops-panel"),
                next,
                () => (this.open = next),
              );
            }}
          >
            <span>${translateText("operations.title")}</span>
            <of-icon
              name="chevron-right"
              size="14"
              class="ops-chevron"
            ></of-icon>
          </button>
          ${
            this.open && me !== null
              ? html`
                  <div class="ops-troops">
                    <span title=${translateText("operations.pool_hint2")}
                      ><of-icon name="troops" size="14"></of-icon>
                      ${renderTroops(resting)}</span
                    >
                    <span title=${translateText("operations.armies_hint")}
                      ><of-icon name="army" size="14"></of-icon>
                      ${renderTroops(marching)}</span
                    >
                  </div>
                  ${this.button(
                    "army",
                    translateText("operations.march"),
                    translateText("operations.how_march"),
                    () => this.arm("march"),
                    { pressed: armed === "march", key: "G" },
                  )}
                  ${this.button(
                    "shield",
                    translateText("operations.hold_borders"),
                    translateText("operations.how_borders"),
                    () => this.holdBorders(),
                    { disabled: pool < 1, key: "H" },
                  )}
                  ${this.button(
                    "airlift",
                    translateText("unit_type.airlift"),
                    translateText(
                      hasAirBase
                        ? "operations.how_airlift"
                        : "operations.airlift_locked",
                      AIRLIFT_FACTS,
                    ),
                    () => this.arm("airlift"),
                    { pressed: armed === "airlift", disabled: !hasAirBase },
                  )}
                  ${this.button(
                    "fleet-order",
                    translateText("unit_type.fleet_order"),
                    translateText(
                      ships > 0
                        ? "operations.how_fleet"
                        : "operations.fleet_locked",
                    ),
                    () => this.arm("fleet"),
                    { pressed: armed === "fleet", disabled: ships === 0 },
                  )}
                  ${
                    armed === "fleet"
                      ? html`<div class="ops-fleet">
                          <div class="ops-chips">
                            ${FLEET_KINDS.map(
                              (kind) =>
                                html`<button
                                  type="button"
                                  class="ops-chip ${order.kind === kind ? "is-picked" : ""}"
                                  ?disabled=${this.count(FLEET_KIND_TYPES[kind]) === 0}
                                  @click=${() => this.setFleet({ kind })}
                                >
                                  ${translateText(`fleet_order.${kind}`)}
                                  ${this.count(FLEET_KIND_TYPES[kind])}
                                </button>`,
                            )}
                          </div>
                          <div class="ops-chips">
                            ${FLEET_PERCENTS.map(
                              (percent) =>
                                html`<button
                                  type="button"
                                  class="ops-chip ${order.percent === percent ? "is-picked" : ""}"
                                  @click=${() => this.setFleet({ percent })}
                                >
                                  ${percent}%
                                </button>`,
                            )}
                          </div>
                        </div>`
                      : nothing
                  }
                  ${
                    armed !== null
                      ? html`<p class="ops-armed-hint">
                          ${translateText(
                            armed === "march"
                              ? "operations.armed_march2"
                              : `operations.armed_${armed}`,
                            AIRLIFT_FACTS,
                          )}
                        </p>`
                      : nothing
                  }
                `
              : nothing
          }
        </section>
      </div>
    `;
  }
}
