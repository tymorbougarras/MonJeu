import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderTroops } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { GoToPlayerEvent } from "../../TransformHandler";
import { SendGarrisonIntentEvent } from "../../Transport";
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

const FLEET_KINDS: FleetKind[] = ["warships", "carriers", "submarines", "all"];
const FLEET_PERCENTS = [25, 50, 75, 100] as const;
const SHARE_STEPS = [10, 25, 50, 75, 100] as const;

/** Which order the panel has armed: the next click on the map carries it. */
type Armed = "march" | "airlift" | "fleet" | null;

/**
 * SovNation "Opérations": everything that moves forces you already have,
 * kept apart from what you buy. On the right edge of the map:
 *  - the share of the army the orders use (the attack ratio);
 *  - march the army (key G, or click here then on the map);
 *  - spread on the borders: the share of the mass at rest flows to them;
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
    if (this.ticks % 4 === 0) this.rev++;
  }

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

  private setShare(percent: number) {
    this.uiState.attackRatio = percent / 100;
    this.requestUpdate();
  }

  private holdBorders() {
    const me = this.me();
    if (me === null) return;
    const troops = Math.floor(me.troops() * this.uiState.attackRatio);
    if (troops < 1) return;
    this.eventBus.emit(new SendGarrisonIntentEvent(troops));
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
      title=${hint}
      @click=${onClick}
    >
      <of-icon name=${icon} size="22" class="ops-icon"></of-icon>
      <span class="ops-label">${label}</span>
      ${opts.key ? html`<kbd class="ops-key">${opts.key}</kbd>` : nothing}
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
    const share = Math.round((this.uiState.attackRatio ?? 0.2) * 100);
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
            @click=${() => (this.open = !this.open)}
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
                    <span title=${translateText("operations.pool_hint")}
                      ><of-icon name="troops" size="14"></of-icon>
                      ${renderTroops(resting)}</span
                    >
                    <span title=${translateText("operations.armies_hint")}
                      ><of-icon name="army" size="14"></of-icon>
                      ${renderTroops(marching)}</span
                    >
                  </div>
                  <div class="ops-share" role="group">
                    <span class="ops-share-label"
                      >${translateText("operations.share", { share })}</span
                    >
                    <input
                      type="range"
                      min="1"
                      max="100"
                      .value=${String(share)}
                      aria-label=${translateText("operations.share_label")}
                      @input=${(e: Event) =>
                        this.setShare(
                          Number((e.target as HTMLInputElement).value),
                        )}
                    />
                    <div class="ops-chips">
                      ${SHARE_STEPS.map(
                        (p) =>
                          html`<button
                            type="button"
                            class="ops-chip ${share === p ? "is-picked" : ""}"
                            @click=${() => this.setShare(p)}
                          >
                            ${p}%
                          </button>`,
                      )}
                    </div>
                  </div>
                  ${this.button(
                    "army",
                    translateText("operations.march"),
                    translateText("operations.march_hint"),
                    () => this.arm("march"),
                    { pressed: armed === "march", key: "G" },
                  )}
                  ${this.button(
                    "shield",
                    translateText("operations.hold_borders"),
                    translateText("operations.hold_borders_hint"),
                    () => this.holdBorders(),
                    { disabled: pool < 1 },
                  )}
                  ${this.button(
                    "airlift",
                    translateText("unit_type.airlift"),
                    translateText(
                      hasAirBase
                        ? "operations.airlift_hint"
                        : "operations.airlift_locked",
                    ),
                    () => this.arm("airlift"),
                    { pressed: armed === "airlift", disabled: !hasAirBase },
                  )}
                  ${this.button(
                    "fleet-order",
                    translateText("unit_type.fleet_order"),
                    translateText(
                      ships > 0
                        ? "operations.fleet_hint"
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
                          ${translateText(`operations.armed_${armed}`)}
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
