import {
  FLEET_TYPES,
  type FleetCount,
} from "@sovnation/engine-api/game/Fleets";
import {
  type BuildableUnit,
  type PlayerBuildableUnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { shipPrice } from "@sovnation/engine-lib/game/SeaRules";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { playCue } from "../../sound/CuePlayer";
import { GoToPositionEvent } from "../../TransformHandler";
import { BuildUnitIntentEvent } from "../../Transport";
import type { UIState } from "../../UIState";
import { translateText } from "../../Utils";
import type { GameView, PlayerView, UnitView } from "../../view";
import { BuildBarChangedEvent } from "../BuildCategories";
import {
  type Asked,
  type Change,
  changeEvent,
  changesFor,
  CREWS,
  fleetOf,
  type FleetPart,
  fleetParts,
  type FleetPlan,
  FleetPlannedEvent,
  FleetPointedEvent,
  missing,
  shipsIn,
  ShowFleetEvent,
  slid,
  type Slide,
  slide,
  step,
  withPlan,
} from "../FleetShares";
import { FLEET_LOOKS, missionText, missionTitle } from "../SeaOrders";
import { smoothFold } from "./lib/ghostLeave";

const say = (key: string, params?: Record<string, string | number>) =>
  translateText(`fleet_panel.${key}`, params);

/** The kinds of ships, in the order of FLEET_TYPES. */
const KINDS = [
  { key: "warship", icon: "warship" },
  { key: "submarine", icon: "submarine" },
  { key: "carrier", icon: "carrier" },
] as const satisfies readonly { key: string; icon: OfIconName }[];

/** With that many missions, the panel opens by itself. */
const OPENS_AT = 2;
/** What was asked shows for that long without a word of the engine (ticks). */
const PATIENCE = 30;
/** The price of ships is asked again this often (ticks). */
const PRICE_EVERY = 10;
/** Under that share of the bar, a part has no room for its icon. */
const ICON_SHARE = 0.16;

interface Drag {
  /** The part on the left of the cut. */
  cut: number;
  /** The parts as they were when it was taken. */
  parts: FleetPart[];
  startX: number;
  /** Pixels of the screen for one ship. */
  perShip: number;
  ships: number;
}

/**
 * SovNation "Ma flotte": the only place where ships are shared out. One bar,
 * cut in as many colours as there are missions, the free ships in grey. A cut
 * is dragged to give ships to the mission beside it; a colour clicked opens
 * that mission, with a plus and a minus for each kind of ship. It shows with
 * the first ship, folded into its title until there are two missions.
 */
@customElement("fleet-panel")
export class FleetPanel extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;

  /** Null as long as the player let the panel decide. */
  @state() private chosen: boolean | null = null;
  @state() private opened: number | null = null;
  @state() private drag: Drag | null = null;
  /** The order the wheel is aimed at: the bar shows it as if it were given. */
  @state() private plan: FleetPlan | null = null;
  private pointed: number | null = null;
  private readonly asked = new Map<number, Asked>();
  private sales: BuildableUnit[] = [];
  private priceAt = -Infinity;
  private drawn = "";

  createRenderRoot() {
    return this;
  }

  init() {
    this.eventBus?.on(BuildBarChangedEvent, () => this.requestUpdate());
    this.eventBus?.on(FleetPlannedEvent, (e) => (this.plan = e.plan));
    this.eventBus?.on(ShowFleetEvent, (e) => {
      this.chosen = true;
      this.opened = e.mission;
      this.point(e.mission);
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.endDrag();
  }

  /** What stands beside it makes room (hud-fleet.css). */
  updated() {
    const panel = this.querySelector(".fleet-panel");
    const isWide = panel?.querySelector(".fleet-bar");
    const size = panel === null ? "none" : isWide ? "open" : "folded";
    if (this.dataset.size !== size) this.dataset.size = size;
  }

  private me(): PlayerView | null {
    const me = this.game?.myPlayer() ?? null;
    return me?.isAlive() === true ? me : null;
  }

  private isOpen(missions: number): boolean {
    return this.chosen ?? missions >= OPENS_AT;
  }

  tick() {
    const me = this.me();
    if (me === null) {
      if (this.drawn !== "") {
        this.drawn = "";
        this.requestUpdate();
      }
      return;
    }
    const missions = me.fleetMissions();
    for (const [id, ask] of this.asked) {
      const mission = missions.find((m) => m.id === id);
      const isDone =
        mission === undefined
          ? shipsIn(ask.ships) === 0
          : mission.wanted.join() === ask.ships.join();
      if (isDone || this.game.ticks() >= ask.until) this.asked.delete(id);
    }
    if (this.opened !== null && !missions.some((m) => m.id === this.opened)) {
      this.opened = null;
      this.point(null);
    }
    const ships = fleetOf(me);
    const now = JSON.stringify([
      missions.map((m) => [m.id, m.wanted, m.stage, m.gold, m.holding]),
      fleetParts(this.game, me, this.asked).map((p) => p.has),
      ships.filter(isMending).length,
      this.uiState?.buildCategory ?? null,
      this.opened === null ? 0 : Number(me.gold() / 50_000n),
    ]);
    if (now !== this.drawn) {
      this.drawn = now;
      this.requestUpdate();
    }
    void this.askPrices(me);
  }

  /** Only while a mission that lacks ships is open. */
  private async askPrices(me: PlayerView) {
    const part = this.openedPart(me);
    if (part === undefined || shipsIn(missing(part)) === 0) return;
    if (this.game.ticks() - this.priceAt < PRICE_EVERY) return;
    this.priceAt = this.game.ticks();
    try {
      this.sales = await me.buildables(
        undefined,
        FLEET_TYPES as readonly PlayerBuildableUnitType[],
      );
      this.requestUpdate();
    } catch {
      // Asked again soon.
    }
  }

  private openedPart(me: PlayerView): FleetPart | undefined {
    if (this.opened === null) return undefined;
    return fleetParts(this.game, me, this.asked).find(
      (p) => p.mission?.id === this.opened,
    );
  }

  // ---- What the player does ------------------------------------------------

  private toggle(e: Event, open: boolean) {
    const panel = (e.currentTarget as Element).closest(".fleet-panel");
    void smoothFold(this, panel, !open, () => (this.chosen = !open));
  }

  private open(id: number | null) {
    this.opened = this.opened === id ? null : id;
    if (this.opened !== null) this.chosen = true;
    playCue("ui/tick");
    this.point(this.opened);
  }

  /** The map shows the mission under the pointer, else the one that is open. */
  private point(id: number | null) {
    const next = id ?? this.opened;
    if (next === this.pointed) return;
    this.pointed = next;
    this.eventBus.emit(new FleetPointedEvent(next));
  }

  private ask(changes: readonly Change[]) {
    for (const change of changes) {
      this.asked.set(change.id, {
        ships: change.ships,
        until: this.game.ticks() + PATIENCE,
      });
      this.eventBus.emit(changeEvent(change));
    }
    this.requestUpdate();
  }

  private grab(e: PointerEvent, cut: number, parts: FleetPart[]) {
    if (e.button !== 0) return;
    const handle = e.currentTarget as HTMLElement;
    const bar = handle.closest(".fleet-bar") as HTMLElement;
    const all = parts.reduce((n, p) => n + shipsIn(p.has), 0);
    e.preventDefault();
    handle.setPointerCapture?.(e.pointerId);
    this.drag = {
      cut,
      parts,
      startX: e.clientX,
      perShip: Math.max(1, bar.getBoundingClientRect().width / all),
      ships: 0,
    };
    playCue("ui/grab");
  }

  private move(e: PointerEvent) {
    const drag = this.drag;
    if (drag === null) return;
    const wanted = Math.round((e.clientX - drag.startX) / drag.perShip);
    const s = slide(drag.parts, drag.cut, wanted);
    const ships = s === null ? 0 : Math.sign(wanted) * shipsIn(s.moved);
    if (ships === drag.ships) return;
    this.drag = { ...drag, ships };
    playCue("ui/tick");
  }

  private endDrag(done = false) {
    const drag = this.drag;
    this.drag = null;
    if (drag === null || !done) return;
    const s = slide(drag.parts, drag.cut, drag.ships);
    playCue("ui/drop");
    if (s !== null) this.ask(changesFor(s));
  }

  private nudge(e: KeyboardEvent, cut: number, parts: FleetPart[]) {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (by === 0) return;
    e.preventDefault();
    const s = slide(parts, cut, by);
    if (s !== null) this.ask(changesFor(s));
  }

  /** Buys what the mission lacks: bought ships go there by themselves. */
  private complete(part: FleetPart) {
    const { place } = part.mission!;
    missing(part).forEach((n, i) => {
      for (let k = 0; k < n; k++) {
        this.eventBus.emit(
          new BuildUnitIntentEvent(
            FLEET_TYPES[i] as PlayerBuildableUnitType,
            place,
          ),
        );
      }
    });
    // Until they are launched.
    this.priceAt = -Infinity;
  }

  // ---- What it shows -------------------------------------------------------

  render() {
    const me = this.me();
    if (me === null) return html``;
    const ships = fleetOf(me);
    // The build menu opens in the same place, and is looked at first.
    const isCovered = (this.uiState?.buildCategory ?? null) !== null;
    if (ships.length === 0 || isCovered) return html``;
    const drag = this.drag;
    const moved = drag && slide(drag.parts, drag.cut, drag.ships);
    let parts = drag?.parts ?? fleetParts(this.game, me, this.asked);
    const open = this.isOpen(parts.length - 1);
    if (moved !== null) parts = slid(parts, moved);
    else if (this.plan !== null) parts = withPlan(parts, this.plan);
    const mending = ships.filter(isMending).length;
    return html`<section
      class="fleet-panel hud-panel ${open ? "" : "is-closed"} ${this.plan === null ? "" : "is-planned"}"
      @pointerleave=${() => this.point(null)}
    >
      <button
        type="button"
        class="fleet-head"
        aria-expanded=${open ? "true" : "false"}
        @click=${(e: Event) => this.toggle(e, open)}
      >
        <of-icon name="fleet-order" size="16"></of-icon>
        <b>${say("title")}</b>
        <span>
          ${say("ships", { count: ships.length })}${
            mending > 0 ? ` · ${say("mending", { count: mending })}` : nothing
          }
        </span>
        <of-icon
          name=${open ? "chevron-up" : "chevron-down"}
          size="14"
        ></of-icon>
      </button>
      ${
        open || this.plan !== null
          ? this.bar(parts, ships.length, moved)
          : nothing
      }
      ${
        open
          ? html`<ul class="fleet-rows">
                ${repeat(
                  parts.filter((p) => p.mission !== null || shipsIn(p.has) > 0),
                  (p) => p.mission?.id ?? (p.plan === undefined ? 0 : -1),
                  (p) => this.row(me, p, parts),
                )}
              </ul>
              ${
                parts.length === 1
                  ? html`<p class="fleet-hint">${say("hint")}</p>`
                  : nothing
              }`
          : nothing
      }
    </section>`;
  }

  private bar(
    parts: FleetPart[],
    all: number,
    moved: Slide | null,
  ): TemplateResult {
    return html`<div
      class="fleet-bar ${this.drag === null ? "" : "is-dragged"}"
      role="group"
      aria-label=${say("title")}
      @pointermove=${(e: PointerEvent) => this.move(e)}
      @pointerup=${() => this.endDrag(true)}
      @pointercancel=${() => this.endDrag()}
    >
      ${parts.map((part, i) => {
        const { mission } = part;
        const count = shipsIn(part.has);
        const isOpen = mission !== null && mission.id === this.opened;
        return html`<button
            type="button"
            class="fleet-part ${isOpen ? "is-open" : ""} ${count === 0 ? "is-empty" : ""}"
            data-tone=${toneOf(part)}
            style="flex-grow:${count}"
            title=${this.titleOf(part)}
            @pointerenter=${() => this.point(mission?.id ?? null)}
            @click=${() => mission !== null && this.open(mission.id)}
          >
            ${
              count / all >= ICON_SHARE
                ? html`<of-icon name=${iconOf(part)} size="16"></of-icon>`
                : nothing
            }
            ${count > 0 ? count : nothing}
          </button>
          ${i < parts.length - 1 ? this.cut(i, parts, moved) : nothing}`;
      })}
    </div>`;
  }

  /** What is dragged between two parts, and what it does while it is. */
  private cut(i: number, parts: FleetPart[], moved: Slide | null) {
    const isHeld = this.drag?.cut === i;
    return html`<i
      class="fleet-cut ${isHeld ? "is-held" : ""}"
      role="slider"
      tabindex="0"
      aria-label=${say("cut")}
      aria-valuenow=${shipsIn(parts[i].has)}
      @pointerdown=${(e: PointerEvent) => this.grab(e, i, parts)}
      @keydown=${(e: KeyboardEvent) => this.nudge(e, i, parts)}
      >${
        isHeld && moved !== null
          ? html`<span class="fleet-tip" data-tone=${toneOf(moved.to)}
              >+${shipsIn(moved.moved)} · ${this.titleOf(moved.to)}</span
            >`
          : nothing
      }</i
    >`;
  }

  private titleOf({ mission, plan }: FleetPart): string {
    if (plan !== undefined) return say(plan.order);
    return mission === null ? say("free") : missionTitle(this.game, mission);
  }

  private row(me: PlayerView, part: FleetPart, parts: FleetPart[]) {
    const { mission, has, wanted } = part;
    const isOpen = mission !== null && mission.id === this.opened;
    const short = shipsIn(missing(part)) > 0;
    const head = html`<of-icon name=${iconOf(part)} size="18"></of-icon>
      <span class="fleet-what">
        <b>${this.titleOf(part)}</b>
        <small
          >${
            mission !== null
              ? missionText(this.game, mission)
              : say(part.plan === undefined ? "free_does" : "planned")
          }</small
        >
      </span>
      <span class="fleet-count"
        >${shipsIn(has)}${
          short ? html`<small> / ${shipsIn(wanted)}</small>` : nothing
        }</span
      >`;
    if (mission === null) {
      return html`<li class="fleet-row" data-tone=${toneOf(part)}>
        <div class="fleet-line">${head}</div>
      </li>`;
    }
    return html`<li
      class="fleet-row ${isOpen ? "is-open" : ""}"
      data-tone=${toneOf(part)}
      @pointerenter=${() => this.point(mission.id)}
    >
      <button
        type="button"
        class="fleet-line"
        aria-expanded=${isOpen ? "true" : "false"}
        @click=${() => this.open(mission.id)}
      >
        ${head}
      </button>
      ${isOpen ? this.details(me, part, parts) : nothing}
    </li>`;
  }

  private details(me: PlayerView, part: FleetPart, parts: FleetPart[]) {
    const mission = part.mission!;
    const lacks = missing(part);
    const crew = CREWS[mission.order];
    return html`<div class="fleet-kinds">
        ${KINDS.map(({ key, icon }, i) => {
          const less = step(parts, part, i, -1);
          const more = step(parts, part, i, 1);
          return html`<div class="fleet-kind ${crew[i] ? "" : "is-off"}">
            <of-icon name=${icon} size="24"></of-icon>
            <span>${say(`kind_${key}`)}</span>
            <div>
              ${this.stepper("minus", say("less"), less)}
              <b>${part.has[i]}</b>
              ${this.stepper("plus", say("more"), more)}
            </div>
          </div>`;
        })}
      </div>
      ${
        shipsIn(lacks) > 0
          ? html`<p class="fleet-lacks">
              ${say("lacks", { ships: shipsText(lacks) })}
            </p>`
          : nothing
      }
      <div class="fleet-does">
        ${shipsIn(lacks) > 0 ? this.completeButton(me, part, lacks) : nothing}
        <button type="button" @click=${() => this.see(mission.place)}>
          <of-icon name="eye" size="15"></of-icon>${say("see")}
        </button>
        <button
          type="button"
          @click=${() => this.ask([{ id: mission.id, ships: [0, 0, 0] }])}
        >
          <of-icon name="close" size="13"></of-icon>${say("cancel")}
        </button>
      </div>`;
  }

  private stepper(icon: OfIconName, name: string, change: Change | null) {
    return html`<button
      type="button"
      aria-label=${name}
      title=${name}
      ?disabled=${change === null}
      @click=${() => change !== null && this.ask([change])}
    >
      <of-icon name=${icon} size="12"></of-icon>
    </button>`;
  }

  /** What it buys, and for how much. */
  private completeButton(me: PlayerView, part: FleetPart, lacks: FleetCount) {
    const price = this.priceOf(me, lacks);
    const missingGold = price === null ? 0n : price - me.gold();
    const isPoor = price === null || missingGold > 0n;
    return html`<button
      type="button"
      class="is-main"
      ?disabled=${isPoor}
      title=${
        missingGold > 0n
          ? translateText("refusal.gold", {
              missing: renderNumber(missingGold),
            })
          : say("buys", { ships: shipsText(lacks) })
      }
      @click=${() => this.complete(part)}
    >
      <of-icon name="plus" size="13"></of-icon>${say("complete")}${
        price === null ? nothing : ` · ${renderNumber(price)}`
      }
    </button>`;
  }

  /** What those ships cost together, null as long as it isn't known. */
  private priceOf(me: PlayerView, lacks: FleetCount): bigint | null {
    let price = 0n;
    for (const [i, n] of lacks.entries()) {
      if (n === 0) continue;
      const type = FLEET_TYPES[i];
      const sale = this.sales.find((b) => b.type === type);
      if (sale === undefined) return null;
      const owned = me.units(type).length;
      price += sale.cost;
      for (let k = 1; k < n && sale.cost > 0n; k++) {
        price += BigInt(shipPrice(type, owned + k));
      }
    }
    return price;
  }

  private see(tile: number) {
    this.eventBus.emit(
      new GoToPositionEvent(this.game.x(tile), this.game.y(tile)),
    );
  }
}

function lookOf({ mission, plan }: FleetPart) {
  const order = (mission ?? plan)?.order;
  return order === undefined
    ? { icon: "shield" as const, tone: "info" }
    : FLEET_LOOKS[order];
}

const toneOf = (part: FleetPart): string => lookOf(part).tone;
const iconOf = (part: FleetPart): OfIconName => lookOf(part).icon;

/** "2 destroyers, 1 submarine". */
function shipsText(count: FleetCount): string {
  return KINDS.flatMap(({ key }, i) =>
    count[i] === 0 ? [] : [say(`count_${key}`, { count: count[i] })],
  ).join(", ");
}

function isMending(ship: UnitView): boolean {
  return ship.warshipState().state !== "patrolling";
}
