import { bulkCost, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { ASSAULT_PLANES } from "@sovnation/engine-lib/game/StrikeRules";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { PickOperationEvent, ToggleOperationsEvent } from "../../InputHandler";
import { Platform } from "../../Platform";
import { playCue } from "../../sound/CuePlayer";
import {
  ArmedOrder,
  armedOrder,
  armOrder,
  DEFAULT_FLEET_ORDER,
  DEFAULT_STRIKE_OPTIONS,
  ENOUGH_BOMBS,
  FleetKind,
  FleetOrder,
  StrikeOptions,
  UIState,
} from "../../UIState";
import {
  renderClock,
  renderPercent,
  showToast,
  translateText,
} from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { BuildBarChangedEvent, FLEET_KIND_TYPES } from "../BuildCategories";
import {
  BOUNTY_SUMS,
  bountySum,
  giveInfluence,
  influenceDesk,
  influenceOrder,
  influenceRefusal,
  influenceStatus,
  priceText,
  statusReason,
  stopInfluence,
} from "../Influence";
import {
  buyAction,
  defendCoast,
  isInfluence,
  lookAt,
  OrderContext,
} from "../MapOrders";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";
import { refusalText } from "../Refusal";
import {
  BoardOrder,
  bombsReady,
  coastThreat,
  CoastThreat,
  lineText,
  MAX_BOMBS,
  MIN_BOMBS,
  OrderStatus,
  orderStatus,
  salvoPrice,
  shareOfTroops,
  statusRefusal,
  watchAssault,
} from "../Strikes";
import { ghostLeave } from "./lib/ghostLeave";

/** The board's orders, in the order of their digits. */
const GROUPS: readonly { key: string; orders: readonly BoardOrder[] }[] = [
  {
    key: "attack",
    orders: ["salvo", "bombers", "saturation", "landing", "assault"],
  },
  { key: "move", orders: ["airlift", "fleet", "defend"] },
];
const ORDERS = GROUPS.flatMap((g) => g.orders);

const ICONS: Record<ArmedOrder, OfIconName> = {
  salvo: "salvo",
  bombers: "bomber",
  saturation: "saturation",
  landing: "landing",
  assault: "assault",
  airlift: "airlift",
  fleet: "fleet-order",
  defend: "shield",
  march: "army",
  mercenaries: "inf-mercenaries",
  embargo: "inf-embargo",
  guerrilla: "inf-guerrilla",
  mobilization: "inf-mobilization",
  bounty: "inf-bounty",
  cyberattack: "inf-cyberattack",
};

const FLEET_KINDS: readonly FleetKind[] = [
  "warships",
  "carriers",
  "submarines",
  "all",
];
const FLEET_PERCENTS = [25, 50, 75, 100] as const;

/** Orders whose soldiers are the share of the attack slider. */
const WITH_TROOPS: readonly ArmedOrder[] = ["landing", "assault", "airlift"];

/** The pointer's look over the map while an order waits (hud-army.css). */
const CURSORS = ["march", "airlift", "fleet", "defend", "strike"] as const;

/** Atom bombs' price is asked again this often (ticks). */
const PRICE_EVERY = 20;

/**
 * SovNation: what the "Operations" button of the command bar opens, just over
 * the bar: every coordinated attack and every move of forces already there,
 * with what it costs, what it waits for or what it needs. Picking one folds
 * the board into a strip that says where to click next, with the choices
 * that order has. A landing under way is followed there too.
 */
@customElement("operations-board")
export class OperationsBoard extends LitElement implements Controller {
  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;

  /** Bumped when the game may have changed what is shown. */
  @state() private rev = 0;
  private ticks = 0;
  private threat: CoastThreat | null = null;

  createRenderRoot() {
    return this;
  }

  init() {
    this.eventBus.on(BuildBarChangedEvent, () => this.requestUpdate());
    // In a pause no tick redraws what the engine answers.
    influenceDesk(this.game).listen(() => {
      const armed = armedOrder(this.uiState);
      if (armed !== null && isInfluence(armed)) this.requestUpdate();
    });
    this.eventBus.on(ToggleOperationsEvent, () => this.toggle());
    foldForOthers(this.eventBus, "operations", () => {
      // An order being aimed is not a panel: it stays.
      if (this.uiState.operationsOpen !== true) return;
      this.uiState.operationsOpen = false;
      this.changed();
    });
    this.eventBus.on(PickOperationEvent, (e) => {
      const order = ORDERS[e.digit - 1];
      if (order !== undefined) this.pick(order);
    });
  }

  tick() {
    this.ticks++;
    const me = this.me();
    const ui = this.uiState;
    if (me === null) {
      if (ui?.operationsOpen === true || (ui && armedOrder(ui) !== null)) {
        this.close();
      }
      if (this.shown) this.rev++;
      return;
    }
    watchAssault(this.game, me);
    const armed = armedOrder(ui);
    if (ui.operationsOpen !== true && armed === null) {
      // Folded: only a landing under way is worth a line.
      const busy = me.landing() !== null || this.contracts(me).length > 0;
      if (busy || this.shown) this.rev++;
      return;
    }
    if (this.ticks % PRICE_EVERY === 1) this.askBombPrice(me);
    if (armed !== null && isInfluence(armed)) this.dropLost(me, armed);
    else if (armed !== null && armed !== "march") {
      this.dropImpossible(me, armed);
    }
    // Seconds count down and troops move: four times a second is plenty.
    if (this.ticks % 3 === 0) this.rev++;
  }

  /** Whether anything was drawn, so that it goes away with its reason. */
  private shown = false;

  private me(): PlayerView | null {
    const me = this.game?.myPlayer() ?? null;
    return me !== null && me.isAlive() && !this.game.inSpawnPhase() ? me : null;
  }

  private context(me: PlayerView): OrderContext {
    return { game: this.game, me, ui: this.uiState, eventBus: this.eventBus };
  }

  private askBombPrice(me: PlayerView) {
    me.buildables(undefined, [UnitType.AtomBomb])
      .then((units) => {
        this.uiState.bombPrice = units.find(
          (u) => u.type === UnitType.AtomBomb,
        );
      })
      .catch((error) => console.warn("Failed to ask a bomb's price", error));
  }

  /** The last airport lost, the last ship sunk: the order goes with it. */
  private dropImpossible(me: PlayerView, order: BoardOrder) {
    const status = this.status(me, order);
    if (status.state !== "locked") return;
    this.close();
    showToast(refusalText(statusRefusal(status)), "red", 2600);
  }

  /** What I do to myself may stop being possible while it is in hand. */
  private dropLost(me: PlayerView, kind: InfluenceKind) {
    const status = influenceStatus(this.game, me, kind);
    if (status.state !== "locked") return;
    this.close();
    showToast(refusalText(statusReason(this.game, me, status)), "red", 2600);
  }

  private status(me: PlayerView, order: BoardOrder): OrderStatus {
    return orderStatus(this.game, me, order, this.uiState.bombPrice ?? null);
  }

  private toggle() {
    const ui = this.uiState;
    const me = this.me();
    if (me === null) return;
    if (ui.operationsOpen === true) {
      this.close();
      return;
    }
    this.eventBus.emit(new PanelOpenedEvent("operations"));
    armOrder(ui, null);
    ui.ghostStructure = null;
    ui.buildCategory = null;
    ui.operationsOpen = true;
    playCue("ui/open");
    this.askBombPrice(me);
    this.changed();
  }

  /** Folds the board and puts down any armed order. */
  private close() {
    if (this.uiState.operationsOpen === true) playCue("ui/close");
    armOrder(this.uiState, null);
    this.uiState.operationsOpen = false;
    this.changed();
  }

  private changed() {
    this.eventBus.emit(new BuildBarChangedEvent());
  }

  private pick(order: BoardOrder) {
    const me = this.me();
    if (me === null) return;
    const status = this.status(me, order);
    if (status.state !== "ready") {
      showToast(
        refusalText(statusRefusal(status)),
        "red",
        status.buy === undefined ? 2600 : 6000,
        status.buy === undefined
          ? undefined
          : buyAction({ eventBus: this.eventBus }, status.buy),
      );
      return;
    }
    if (order === "defend") {
      // The threatened coast is known: one click is enough.
      const threat = coastThreat(this.game, me);
      if (threat !== null) {
        this.close();
        defendCoast(this.context(me), threat.tile);
        lookAt(this.context(me), threat.tile);
        return;
      }
    }
    armOrder(this.uiState, order);
    playCue("order/aim");
    if (order === "fleet") {
      const kind = (this.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER).kind;
      if (this.ships(me, kind) === 0) this.setFleet({ kind: "all" });
    }
    this.changed();
  }

  private ships(me: PlayerView, kind: FleetKind): number {
    return me.units(...FLEET_KIND_TYPES[kind]).length;
  }

  private setOptions(change: Partial<StrikeOptions>) {
    this.uiState.strikeOptions = {
      ...(this.uiState.strikeOptions ?? DEFAULT_STRIKE_OPTIONS),
      ...change,
    };
    this.requestUpdate();
  }

  private setFleet(change: Partial<FleetOrder>) {
    this.uiState.fleetOrder = {
      ...(this.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER),
      ...change,
    };
    this.requestUpdate();
  }

  /** The board, or the strip of an order in hand, leaves the way its
   * direction does, whatever put it away: a pick, Escape, the click on the
   * map, another panel. */
  willUpdate() {
    if (!this.uiState) return;
    const open = this.uiState.operationsOpen === true;
    if (!open) ghostLeave(this.querySelector(".ops-board"));
    if (open || armedOrder(this.uiState) === null) {
      ghostLeave(this.querySelector(".ops-aim"));
    }
  }

  updated() {
    const armed = this.uiState ? armedOrder(this.uiState) : null;
    const cursor =
      armed === null
        ? null
        : (CURSORS as readonly string[]).includes(armed)
          ? armed
          : "strike";
    for (const name of CURSORS) {
      document.body.classList.toggle(`sov-armed-${name}`, name === cursor);
    }
    const float = this.querySelector<HTMLElement>(".ops-float");
    this.shown = float !== null;
    this.clearRanking(float);
    // The guide and the attacks under way stand above it (hud.css).
    document.documentElement.style.setProperty(
      "--sov-ops-h",
      float === null ? "0px" : `${float.offsetHeight + 10}px`,
    );
    this.clearAttacks(float !== null);
  }

  /**
   * On a low window the board leaves the attacks under way no room but the
   * top row's: they wait until it closes.
   */
  private clearAttacks(open: boolean) {
    const rect = (s: string) =>
      document.querySelector(s)?.getBoundingClientRect();
    const attacks = open ? rect("attacks-display") : undefined;
    const top = rect("sov-top-stats")?.bottom ?? 0;
    document.body.classList.toggle(
      "sov-ops-over-attacks",
      attacks !== undefined && attacks.height > 0 && attacks.top < top,
    );
  }

  /** Where the board and the ranking would share a spot, the ranking waits. */
  private clearRanking(float: HTMLElement | null) {
    const board = float?.querySelector(".ops-board, .ops-aim") ?? null;
    const ranking = document.querySelector("sov-ranking > *");
    const a = board?.getBoundingClientRect();
    const b = ranking?.getBoundingClientRect();
    const share =
      a !== undefined &&
      b !== undefined &&
      a.right > b.left &&
      a.left < b.right &&
      a.bottom > b.top &&
      a.top < b.bottom;
    document.body.classList.toggle("sov-ops-over-ranking", share);
  }

  render() {
    if (!this.game || !this.uiState) return nothing;
    const me = this.me();
    if (me === null) return nothing;
    const ui = this.uiState;
    const armed = armedOrder(ui);
    const landing = this.renderLanding(me);
    const contracts = this.renderContracts(me);
    const main =
      ui.operationsOpen === true
        ? this.renderBoard(me)
        : armed !== null
          ? this.renderAim(me, armed)
          : nothing;
    if (landing === nothing && main === nothing && contracts === nothing) {
      return nothing;
    }
    return html`<div class="ops-float">${landing}${contracts}${main}</div>`;
  }

  // ------------------------------------------------------------- the board

  private renderBoard(me: PlayerView) {
    if (this.ticks % 9 === 0 || this.threat === null) {
      this.threat = coastThreat(this.game, me);
    }
    return html`<section
      class="ops-board hud-panel"
      aria-label=${translateText("operations.title")}
      @contextmenu=${(e: Event) => e.preventDefault()}
    >
      <header class="ops-board-head">
        <b>${translateText("operations.title")}</b>
        <span>${translateText("operations.board_hint")}</span>
        <button
          type="button"
          class="sov-fly-close"
          aria-label=${translateText("build_menu.back")}
          @click=${() => this.close()}
        >
          <of-icon name="close" size="10"></of-icon>
        </button>
      </header>
      <div class="ops-groups">
        ${GROUPS.map(
          (group) =>
            html`<div class="ops-group" data-group=${group.key}>
              <h3>${translateText(`operations.group_${group.key}`)}</h3>
              ${group.orders.map((order) => this.renderRow(me, order))}
              ${group.key === "move" ? this.renderChain() : nothing}
            </div>`,
        )}
      </div>
    </section>`;
  }

  /** One line on what orders do together, under the shorter column. */
  private renderChain() {
    return html`<p class="ops-chain">
      <b>${translateText("operations.chain")}</b>
      ${translateText("operations.chain_how")}
    </p>`;
  }

  private renderRow(me: PlayerView, order: BoardOrder) {
    const status = this.status(me, order);
    const name = translateText(`strikes.name.${order}`);
    const threat = order === "defend" ? this.threat : null;
    const note =
      threat !== null
        ? lineText("strikes.status", {
            key: "threat",
            params: { name: threat.name },
          })
        : lineText("strikes.status", status.note);
    const how = translateText(
      threat !== null ? "strikes.how.defend_now" : `strikes.how.${order}`,
      { planes: ASSAULT_PLANES },
    );
    const digit = ORDERS.indexOf(order) + 1;
    return html`<div
      class="ops-row"
      data-order=${order}
      data-state=${threat !== null ? "threat" : status.state}
    >
      <button
        type="button"
        class="ops-row-main"
        aria-disabled=${status.state === "ready" ? "false" : "true"}
        @click=${() => this.pick(order)}
      >
        <span class="ops-row-icon">
          <of-icon name=${ICONS[order]} size="22"></of-icon>
          ${
            Platform.hasKeyboard
              ? html`<kbd class="ops-key">${digit}</kbd>`
              : nothing
          }
        </span>
        <span class="ops-row-name">${name}</span>
        <span class="ops-row-how">${how}</span>
      </button>
      <div class="ops-row-state">
        <span class="ops-row-note">${note}</span>
        ${
          status.price > 0n && status.state === "ready"
            ? html`<span class="ops-row-price"
                ><of-icon name="gold" size="11"></of-icon>${renderNumber(
                  status.price,
                )}</span
              >`
            : nothing
        }
        ${
          status.buy === undefined
            ? nothing
            : html`<button
                type="button"
                class="ops-buy"
                @click=${() =>
                  buyAction({ eventBus: this.eventBus }, status.buy!).run()}
              >
                <of-icon name="buy" size="12"></of-icon>
                ${translateText("strikes.buy_short")}
              </button>`
        }
      </div>
    </div>`;
  }

  // -------------------------------------------------- waiting for the click

  private renderAim(me: PlayerView, order: ArmedOrder) {
    if (isInfluence(order)) return this.renderInfluence(me, order);
    const troops = shareOfTroops(me, this.uiState);
    const choices = this.renderChoices(me, order);
    return html`<section
      class="ops-aim hud-panel"
      data-order=${order}
      aria-live="polite"
      @contextmenu=${(e: Event) => e.preventDefault()}
    >
      <span class="ops-aim-icon">
        <of-icon name=${ICONS[order]} size="24"></of-icon>
      </span>
      <div class="ops-aim-text">
        <b>${translateText(`strikes.name.${order}`)}</b>
        <span>${translateText(`strikes.click.${order}`)}</span>
      </div>
      ${
        WITH_TROOPS.includes(order)
          ? html`<span
              class="ops-aim-meta"
              title=${translateText("strikes.troops_hint")}
            >
              <of-icon name="troops" size="14"></of-icon>${renderTroops(troops)}
              <small>${renderPercent(this.uiState.attackRatio * 100)}</small>
            </span>`
          : nothing
      }
      ${this.renderPrice(me, order)}
      <button
        type="button"
        class="ops-aim-cancel"
        title=${Platform.hasKeyboard ? "Esc" : ""}
        @click=${() => this.close()}
      >
        ${translateText("strikes.cancel")}
      </button>
      ${choices === nothing ? nothing : html`<i class="ops-aim-break"></i>${choices}`}
    </section>`;
  }

  /**
   * An Influence in hand: on whom (a click says it, or the country whose
   * card opened it), what it costs, and the sum of a bounty.
   */
  private renderInfluence(me: PlayerView, kind: InfluenceKind) {
    const id = this.uiState.influenceTarget ?? null;
    const target =
      id !== null && this.game.hasPlayer(id) ? this.game.player(id) : null;
    // Nothing to point at: a button gives it.
    const known = target !== null || kind === "mobilization";
    const order = influenceOrder(me, this.uiState, kind, id, null);
    const aim = known ? influenceDesk(this.game).read(order) : null;
    const refusal =
      aim !== null && aim.block !== null
        ? influenceRefusal(this.game, me, aim)
        : null;
    const price =
      kind === "bounty"
        ? renderNumber(order.gold)
        : aim !== null && aim.price > 0
          ? renderNumber(aim.price)
          : priceText(influenceStatus(this.game, me, kind));
    const line =
      refusal !== null
        ? refusalText(refusal)
        : target !== null
          ? translateText("influence.against", { name: target.displayName() })
          : translateText(`influence.click.${kind}`);
    return html`<section
      class="ops-aim hud-panel"
      data-order=${kind}
      aria-live="polite"
      @contextmenu=${(e: Event) => e.preventDefault()}
    >
      <span class="ops-aim-icon">
        <of-icon name=${ICONS[kind]} size="24"></of-icon>
      </span>
      <div class="ops-aim-text" ?data-bad=${refusal !== null}>
        <b>${translateText(`influence.name.${kind}`)}</b>
        <span>${line}</span>
      </div>
      <span class="ops-aim-meta"
        ><of-icon name="gold" size="14"></of-icon>${price}</span
      >
      ${
        known
          ? html`<button
              type="button"
              class="ops-aim-go"
              ?disabled=${refusal !== null}
              @click=${() => void giveInfluence(this.context(me), order)}
            >
              ${translateText(`influence.go.${kind}`)}
            </button>`
          : nothing
      }
      <button
        type="button"
        class="ops-aim-cancel"
        title=${Platform.hasKeyboard ? "Esc" : ""}
        @click=${() => this.close()}
      >
        ${translateText("strikes.cancel")}
      </button>
      ${
        kind === "bounty"
          ? html`<i class="ops-aim-break"></i>${this.renderSums(me)}`
          : nothing
      }
    </section>`;
  }

  private renderSums(me: PlayerView) {
    const picked = bountySum(me, this.uiState);
    const gold = Number(me.gold());
    return html`<div class="ops-choice">
      ${BOUNTY_SUMS.map((sum) =>
        this.chip(
          renderNumber(sum),
          sum === picked,
          () => {
            this.uiState.bountyGold = sum;
            this.changed();
          },
          { disabled: sum > gold },
        ),
      )}
      <span>${translateText("influence.bounty_fee")}</span>
    </div>`;
  }

  /** The mercenaries I pay: they cost gold every second, so they are shown. */
  private contracts(me: PlayerView) {
    return (me.influence()?.own ?? []).filter((i) => i.kind === "mercenaries");
  }

  private renderContracts(me: PlayerView) {
    const contracts = this.contracts(me);
    if (contracts.length === 0) return nothing;
    return contracts.map((c) => {
      const target = this.game.playerBySmallID(c.target);
      const name = target.isPlayer()
        ? (target as PlayerView).displayName()
        : "";
      const seconds = Math.max(
        0,
        Math.ceil((c.until - this.game.ticks()) / 10),
      );
      return html`<div class="ops-landing ops-contract hud-panel">
        <of-icon name="inf-mercenaries" size="18"></of-icon>
        <b>${translateText("influence.contract", { name })}</b>
        <span
          >${translateText("influence.contract_pay", {
            gold: renderNumber(c.perSecond),
            time: renderClock(seconds),
          })}</span
        >
        <button
          type="button"
          class="ops-aim-cancel"
          @click=${() => stopInfluence({ eventBus: this.eventBus }, c.id)}
        >
          ${translateText("influence.contract_stop")}
        </button>
      </div>`;
    });
  }

  private renderPrice(me: PlayerView, order: ArmedOrder) {
    let price: string | null = null;
    if (order === "salvo") {
      price = translateText("strikes.price_each", {
        gold: renderNumber(salvoPrice(this.game, me)),
      });
    } else if (order === "saturation" && this.uiState.bombPrice) {
      const bomb = this.uiState.bombPrice;
      const { bombs } = this.options();
      const count = bombsReady(me, bombs, bomb);
      // How many it takes is known once a spot is aimed at.
      price =
        bombs === ENOUGH_BOMBS
          ? translateText("strikes.price_per_bomb", {
              gold: renderNumber(bomb.cost),
            })
          : renderNumber(bulkCost(bomb, Math.max(1, count)));
    }
    if (price === null) return nothing;
    return html`<span class="ops-aim-meta"
      ><of-icon name="gold" size="14"></of-icon>${price}</span
    >`;
  }

  private options(): StrikeOptions {
    return this.uiState.strikeOptions ?? DEFAULT_STRIKE_OPTIONS;
  }

  private chip(
    label: string | TemplateResult,
    picked: boolean,
    onClick: () => void,
    opts: { disabled?: boolean; title?: string } = {},
  ) {
    return html`<button
      type="button"
      class="ops-chip ${picked ? "is-picked" : ""}"
      aria-pressed=${picked ? "true" : "false"}
      ?disabled=${opts.disabled === true}
      title=${opts.title ?? ""}
      @click=${(e: MouseEvent) => {
        // Space and the letters must stay the game's after a mouse click.
        if (e.detail > 0) (e.currentTarget as HTMLElement).blur();
        onClick();
      }}
    >
      ${label}
    </button>`;
  }

  private renderChoices(me: PlayerView, order: ArmedOrder) {
    switch (order) {
      case "landing":
      case "assault": {
        const options = this.options();
        return html`<div class="ops-choice">
          <span>${translateText("strikes.with")}</span>
          ${(["salvo", "bombers"] as const).map((kind) => {
            const status = this.status(me, kind);
            const off = status.state !== "ready";
            return this.chip(
              html`<of-icon name=${ICONS[kind]} size="14"></of-icon>
                ${translateText(`strikes.name.${kind}`)}`,
              options[kind] && !off,
              () => this.setOptions({ [kind]: !options[kind] }),
              {
                disabled: off,
                title: lineText("strikes.status", status.note),
              },
            );
          })}
        </div>`;
      }
      case "saturation": {
        const most = bombsReady(me, MAX_BOMBS, this.uiState.bombPrice ?? null);
        const { bombs } = this.options();
        const enough = bombs === ENOUGH_BOMBS;
        const wanted = Math.min(bombs, Math.max(MIN_BOMBS, most));
        return html`<div class="ops-choice">
          ${this.chip(
            translateText("strikes.enough"),
            enough,
            () => this.setOptions({ bombs: ENOUGH_BOMBS }),
            { title: translateText("strikes.enough_title") },
          )}
          ${[2, 3, 4, 6, 8].map((n) =>
            this.chip(
              `${n}`,
              n === wanted,
              () => this.setOptions({ bombs: n }),
              { disabled: n > most },
            ),
          )}
          <span>${translateText("strikes.bombs")}</span>
        </div>`;
      }
      case "fleet": {
        const order = this.uiState.fleetOrder ?? DEFAULT_FLEET_ORDER;
        return html`<div class="ops-choice">
          ${FLEET_KINDS.map((kind) =>
            this.chip(
              `${translateText(`fleet_order.${kind}`)} ${this.ships(me, kind)}`,
              order.kind === kind,
              () => this.setFleet({ kind }),
              { disabled: this.ships(me, kind) === 0 },
            ),
          )}
          <i class="ops-choice-sep"></i>
          ${FLEET_PERCENTS.map((percent) =>
            this.chip(renderPercent(percent), order.percent === percent, () =>
              this.setFleet({ percent }),
            ),
          )}
        </div>`;
      }
      default:
        return nothing;
    }
  }

  // ---------------------------------------------------- landing under way

  private renderLanding(me: PlayerView) {
    const landing = me.landing();
    if (landing === null) return nothing;
    const owner = this.game.owner(landing.tile);
    const name =
      owner.isPlayer() && owner !== me
        ? (owner as PlayerView).displayName()
        : null;
    const seconds = Math.max(
      0,
      Math.ceil((landing.until - this.game.ticks()) / 10),
    );
    // The boats take a moment to touch land once their time is up.
    const step =
      landing.phase === "boats" && seconds === 0 ? "ashore" : landing.phase;
    return html`<button
      type="button"
      class="ops-landing hud-panel"
      data-phase=${landing.phase}
      title=${translateText("strikes.landing.look")}
      @click=${() => lookAt(this.context(me), landing.tile)}
    >
      <of-icon name="landing" size="18"></of-icon>
      <b
        >${
          name === null
            ? translateText("strikes.name.landing")
            : translateText("strikes.landing.at", { name })
        }</b
      >
      <span>${translateText(`strikes.landing.${step}`, { seconds })}</span>
    </button>`;
  }
}
