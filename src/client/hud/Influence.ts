import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerID, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  InfluenceAim,
  InfluenceBlock,
  InfluenceKind,
  InfluenceOrder,
  isOwnInfluence,
} from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  BOUNTY_MIN,
  bountyPot,
  INFLUENCE_TICKS,
  influenceFloor,
  MERCENARY_PAY_PER_1000,
  repeatFactor,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { SendInfluenceIntentEvent } from "../Transport";
import { armOrder, UIState } from "../UIState";
import { renderClock, showToast, translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import { BuildBarChangedEvent } from "./BuildCategories";
import type { OrderContext } from "./MapOrders";
import {
  Refusal,
  showRefusal,
  truceRefusal,
  truceSecondsLeft,
} from "./Refusal";
import type { AimReading, Line } from "./Strikes";

/**
 * SovNation "Influence" on the screen: what each of the six would do and cost
 * now, and how it is ordered. The engine answers those questions itself
 * (Influence.aimInfluence, in the worker), so what the screen says before a
 * click is what the click does.
 */

/** A sum is asked for again when it is older than this (ms). */
const STALE_MS = 450;
/** Answers kept: the ones of past places of the pointer are let go. */
const MOST_KEPT = 200;

interface Answer {
  aim: InfluenceAim;
  at: number;
}

function placeKey(o: InfluenceOrder): string {
  return `${o.kind}|${o.target}|${o.tile}|${o.gold}`;
}
/** Apart when no place is asked about: a spot's answer isn't the bar's. */
function countryKey(o: InfluenceOrder): string {
  return `${o.kind}|${o.target}|${o.tile === null}`;
}

/** An order sent that the engine has not carried out yet. */
interface SentOrder {
  kind: InfluenceKind;
  price: number;
  tick: number;
}
/** An order is carried out within this many ticks, but in a pause. */
const SENT_TICKS = 10;

/** Asks the engine what orders would do, one question at a time. */
export class InfluenceDesk {
  private answers = new Map<string, Answer>();
  private latest = new Map<string, InfluenceAim>();
  /** Waiting to be asked: the last place looked at, for each country. */
  private pending = new Map<string, InfluenceOrder>();
  private asking = false;
  private listeners = new Set<() => void>();
  /** One is being given: a second click must not give it twice. */
  giving = false;
  private sent: SentOrder[] = [];

  constructor(private readonly game: GameView) {}

  /** Calls `fn` each time an answer came. Returns how to stop. */
  listen(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * What `order` would do, as last answered: for that very place if it is
   * known, else for the same country. Null until the first answer.
   */
  read(order: InfluenceOrder): InfluenceAim | null {
    const known = this.answers.get(placeKey(order));
    if (known === undefined || performance.now() - known.at > STALE_MS) {
      this.pending.set(countryKey(order), order);
      void this.flush();
    }
    return known?.aim ?? this.latest.get(countryKey(order)) ?? null;
  }

  /** What `order` would do, asked now. Null when nobody can say. */
  async ask(order: InfluenceOrder): Promise<InfluenceAim | null> {
    const me = this.game.myPlayer();
    if (me === null) return null;
    try {
      const [aim] = await this.game.worker.influenceAims(me.id(), [order]);
      this.keep(order, aim);
      return aim ?? null;
    } catch (error) {
      console.warn("Failed to aim an influence", error);
      return null;
    }
  }

  noteSent(kind: InfluenceKind, price: number): void {
    this.sent.push({ kind, price, tick: this.game.ticks() });
  }

  /**
   * What was ordered and hasn't happened yet: in a pause the engine still
   * answers as if none of it had been.
   */
  waiting(): readonly SentOrder[] {
    const now = this.game.ticks();
    this.sent = this.sent.filter((s) => now - s.tick < SENT_TICKS);
    return this.sent;
  }

  private keep(order: InfluenceOrder, aim: InfluenceAim | undefined) {
    if (aim === undefined) return;
    if (this.answers.size >= MOST_KEPT) this.answers.clear();
    this.answers.set(placeKey(order), { aim, at: performance.now() });
    this.latest.set(countryKey(order), aim);
  }

  private async flush(): Promise<void> {
    const me = this.game.myPlayer();
    if (this.asking || me === null) return;
    this.asking = true;
    // Everything asked for while the screen is drawn goes in one question.
    await Promise.resolve();
    const orders = [...this.pending.values()];
    this.pending.clear();
    try {
      const aims = await this.game.worker.influenceAims(me.id(), orders);
      orders.forEach((order, i) => this.keep(order, aims[i]));
    } catch (error) {
      console.warn("Failed to aim an influence", error);
      this.asking = false;
      return;
    }
    this.asking = false;
    for (const fn of this.listeners) fn();
    if (this.pending.size > 0) void this.flush();
  }
}

const desks = new WeakMap<GameView, InfluenceDesk>();

/** The one desk of this game. */
export function influenceDesk(game: GameView): InfluenceDesk {
  let desk = desks.get(game);
  if (desk === undefined) {
    desk = new InfluenceDesk(game);
    desks.set(game, desk);
  }
  return desk;
}

// ------------------------------------------------------------------- sums

/** Sums a bounty can be put at in one click. */
export const BOUNTY_SUMS: readonly number[] = [
  100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000,
];
const BOUNTY_FIRST = 250_000;

/** The sum in hand: the one picked, or the most I can pay under it. */
export function bountySum(me: PlayerView, ui: UIState): number {
  const picked = ui.bountyGold ?? BOUNTY_FIRST;
  const gold = Number(me.gold());
  if (gold >= picked) return picked;
  let best = BOUNTY_MIN;
  for (const sum of BOUNTY_SUMS) {
    if (sum <= gold && sum <= picked) best = sum;
  }
  return best;
}

/** The next sum I can pay after the one in hand, then the least again. */
export function nextBountySum(me: PlayerView, ui: UIState): number {
  const now = bountySum(me, ui);
  const gold = Number(me.gold());
  return BOUNTY_SUMS.find((s) => s > now && s <= gold) ?? BOUNTY_MIN;
}

/** Whether `kind` is aimed at a spot, not only at a country. */
function needsSpot(kind: InfluenceKind): boolean {
  return kind === "mercenaries" || kind === "guerrilla";
}

/** The order a click on `tile` gives, on `target` for what is aimed at one. */
export function influenceOrder(
  me: PlayerView,
  ui: UIState,
  kind: InfluenceKind,
  target: PlayerID | null,
  tile: TileRef | null,
): InfluenceOrder {
  return {
    kind,
    target: isOwnInfluence(kind) ? null : target,
    tile: needsSpot(kind) ? tile : null,
    gold: kind === "bounty" ? bountySum(me, ui) : 0,
  };
}

// ---------------------------------------------------------- the build bar

export interface InfluenceStatus {
  state: "ready" | "poor" | "locked";
  /** Why it can't be ordered, null when it can be, or for want of gold. */
  block: InfluenceBlock | null;
  /** Seconds until it can be again, 0 when nobody knows. */
  seconds: number;
  price: number;
  /** The price is the least there is: it follows the country aimed at. */
  from: boolean;
}

/** Whether `kind` can be ordered now, on whomever, and from how much. */
export function influenceStatus(
  game: GameView,
  me: PlayerView,
  kind: InfluenceKind,
): InfluenceStatus {
  const uses = me.influence()?.uses ?? [];
  const floor = influenceFloor(kind, repeatFactor(uses, kind, game.ticks()));
  const own = isOwnInfluence(kind);
  const truce = truceSecondsLeft(game);
  if (!own && truce > 0) {
    return {
      state: "locked",
      block: "truce",
      seconds: truce,
      price: floor,
      from: true,
    };
  }
  const aim = own
    ? influenceDesk(game).read({ kind, target: null, tile: null, gold: 0 })
    : null;
  const price = aim === null ? floor : aim.price;
  const from = !own;
  if (aim !== null && aim.block !== null && aim.block !== "gold") {
    const seconds = secondsUntil(game, aim.until);
    return { state: "locked", block: aim.block, seconds, price, from };
  }
  const state = me.gold() < BigInt(price) ? "poor" : "ready";
  return { state, block: null, seconds: 0, price, from };
}

/** Why it can't be ordered at all now, in a sentence. */
export function statusReason(
  game: GameView,
  me: PlayerView,
  status: InfluenceStatus,
): Refusal {
  const { block, seconds, price } = status;
  return influenceRefusal(game, me, {
    block: block ?? "gold",
    until: game.ticks() + seconds * 10,
    price,
    target: 0,
  });
}

/** The same in two words, where the price would be. */
export function statusNote({ block, seconds }: InfluenceStatus): string {
  return translateText(`influence.short.${block ?? "gold"}`, {
    time: renderClock(seconds),
  });
}

export function priceText({ price, from }: InfluenceStatus): string {
  const gold = renderNumber(price);
  return from ? translateText("influence.from", { gold }) : gold;
}

/**
 * The line under its name: what it does, or, while one I ordered runs, on
 * whom and for how long. This is the only place that remembers it was me.
 */
export function influenceFact(
  game: GameView,
  me: PlayerView,
  kind: InfluenceKind,
): string {
  const own = me.influence()?.own.filter((i) => i.kind === kind) ?? [];
  const last = own[own.length - 1];
  if (last !== undefined) {
    return translateText("influence.on_now", {
      name: nameOf(game, last.target),
      time: renderClock(secondsUntil(game, last.until)),
    });
  }
  return translateText(`influence.fact.${kind}`, {
    seconds: INFLUENCE_TICKS[kind] / 10,
  });
}

function secondsUntil(game: GameView, tick: number): number {
  return Math.max(0, Math.ceil((tick - game.ticks()) / 10));
}

// ------------------------------------------------------------ on the map

/** Why an order is refused, as a line the player reads. */
export function influenceRefusal(
  game: GameView,
  me: PlayerView,
  aim: Pick<InfluenceAim, "block" | "until" | "price" | "target">,
): Refusal {
  const seconds = secondsUntil(game, aim.until);
  switch (aim.block) {
    case "truce":
      return truceRefusal(game) ?? { key: "strike_protected" };
    case "gold":
      return {
        key: "gold",
        params: { missing: renderNumber(BigInt(aim.price) - me.gold()) },
      };
    case "too_little":
      return {
        key: "inf_too_little",
        params: { gold: renderNumber(BOUNTY_MIN) },
      };
    case "running":
    case "sheltered":
      return {
        key: `inf_${aim.block}`,
        params: { time: renderClock(seconds) },
      };
    default:
      return { key: `inf_${aim.block ?? "no_target"}` };
  }
}

/** Whom a click at `tile` is about, or why nobody. */
function countryAt(
  { game, me }: Pick<OrderContext, "game" | "me">,
  tile: TileRef,
): PlayerView | Refusal {
  if (!game.isLand(tile)) return { key: "strike_on_sea" };
  if (game.isImpassable(tile)) return { key: "impassable" };
  const owner = game.owner(tile);
  if (owner === me) return { key: "own_land_strike" };
  if (!owner.isPlayer()) return { key: "strike_nobody" };
  const other = owner as PlayerView;
  if (other.isMercenary()) return { key: "inf_no_target" };
  if (other.type() === PlayerType.Bot) return { key: "inf_no_target" };
  if (me.isOnSameTeam(other)) return { key: "ally" };
  return other;
}

/**
 * A country's card or the ranking already said whom the order in hand is on:
 * a click on another one changes that, the button gives the order.
 */
export function movesTarget(ui: UIState, target: PlayerID): boolean {
  const aimedAt = ui.influenceTarget ?? null;
  return aimedAt !== null && aimedAt !== target;
}

/** What a click on `tile` would do with `kind` armed. */
export function readInfluence(
  ctx: OrderContext,
  kind: InfluenceKind,
  tile: TileRef,
): AimReading {
  const { game, me, ui } = ctx;
  let target: PlayerID | null = null;
  if (!isOwnInfluence(kind)) {
    const country = countryAt(ctx, tile);
    if ("key" in country) return { refusal: country };
    target = country.id();
    if (movesTarget(ui, target)) {
      const params = { name: country.displayName() };
      return {
        refusal: null,
        title: { key: "influence_instead", params },
        detail: null,
      };
    }
  }
  const order = influenceOrder(me, ui, kind, target, tile);
  const aim = influenceDesk(game).read(order);
  if (aim === null) {
    const other = target === null ? me : (game.owner(tile) as PlayerView);
    return {
      refusal: null,
      title: { key: kind, params: { name: other.displayName() } },
      detail: null,
    };
  }
  if (aim.block !== null) {
    return { refusal: influenceRefusal(game, me, aim) };
  }
  return {
    refusal: null,
    title: { key: kind, params: { name: nameOf(game, aim.target) } },
    detail: aimDetail(game, kind, aim),
    at: aim.tile,
  };
}

function nameOf(game: GameView, smallID: number): string {
  const player = game.playerBySmallID(smallID);
  return player.isPlayer() ? (player as PlayerView).displayName() : "";
}

/** What it costs and how much of it there is. */
export function aimDetail(
  game: GameView,
  kind: InfluenceKind,
  aim: InfluenceAim,
): Line {
  const params: Line["params"] = {
    gold: renderNumber(aim.price),
    seconds: INFLUENCE_TICKS[kind] / 10,
  };
  switch (kind) {
    case "mercenaries":
      params.troops = renderTroops(aim.size);
      params.pay = renderNumber((aim.size / 1000) * MERCENARY_PAY_PER_1000);
      break;
    case "mobilization":
      params.troops = renderTroops(aim.size);
      break;
    case "bounty": {
      params.gold = renderNumber(bountyPot(aim.price));
      // The share of its land to take for the whole sum.
      const target = game.playerBySmallID(aim.target);
      const land = target.isPlayer() ? target.numTilesOwned() : aim.size;
      const percent = Math.ceil((100 * aim.size) / Math.max(1, land));
      params.percent = Math.min(100, percent);
      break;
    }
    default:
      params.count = aim.size;
      params.tiles = renderNumber(aim.size);
  }
  return { key: `${kind}_detail`, params };
}

// --------------------------------------------------------------- ordering

/** Puts `kind` in hand, on `target` already when a country's card opened it. */
export function armInfluence(
  { ui, eventBus }: Pick<OrderContext, "ui" | "eventBus">,
  kind: InfluenceKind,
  target: PlayerID | null = null,
): void {
  armOrder(ui, kind);
  ui.influenceTarget = target;
  eventBus.emit(new BuildBarChangedEvent());
}

/** Gives `order`, once the engine said that it can be; says why otherwise. */
export async function giveInfluence(
  ctx: OrderContext,
  order: InfluenceOrder,
): Promise<boolean> {
  const desk = influenceDesk(ctx.game);
  if (desk.giving) return false;
  desk.giving = true;
  try {
    return await give(ctx, order, desk);
  } finally {
    desk.giving = false;
  }
}

/** Why `aim` can't be ordered after what already waits to be done. */
function waitingRefusal(
  me: PlayerView,
  aim: InfluenceAim,
  waiting: readonly SentOrder[],
): Refusal | null {
  // Its price, and whether it can be at all, depend on the first one.
  if (aim.kind !== "bounty" && waiting.some((s) => s.kind === aim.kind)) {
    return { key: "inf_waiting" };
  }
  let spent = 0;
  for (const { price } of waiting) spent += price;
  const missing = BigInt(aim.price + spent) - me.gold();
  if (missing <= 0n) return null;
  return { key: "gold", params: { missing: renderNumber(missing) } };
}

async function give(
  ctx: OrderContext,
  order: InfluenceOrder,
  desk: InfluenceDesk,
): Promise<boolean> {
  const { game, me, ui, eventBus } = ctx;
  const aim = await desk.ask(order);
  if (aim === null) return false;
  const refusal =
    aim.block !== null
      ? influenceRefusal(game, me, aim)
      : waitingRefusal(me, aim, desk.waiting());
  if (refusal !== null) {
    showRefusal(refusal);
    return false;
  }
  desk.noteSent(order.kind, aim.price);
  eventBus.emit(new SendInfluenceIntentEvent({ type: "influence", ...order }));
  const name = nameOf(game, aim.target);
  showToast(
    translateText(`strikes.sent.${order.kind}`, { name }),
    "green",
    3200,
  );
  // Another one may have been picked while the engine was asked.
  // Its list closes with it: left open with nothing in hand, the next digits
  // and clicks would do something else than they did a moment before.
  if (ui.strikeArmed === order.kind) {
    armOrder(ui, null);
    ui.buildCategory = null;
    eventBus.emit(new BuildBarChangedEvent());
  }
  return true;
}

/** Sends the mercenaries of the contract `id` away. */
export function stopInfluence(
  { eventBus }: Pick<OrderContext, "eventBus">,
  id: number,
): void {
  eventBus.emit(new SendInfluenceIntentEvent({ type: "influence_stop", id }));
}
