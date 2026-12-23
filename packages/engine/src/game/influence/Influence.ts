import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MessageType,
  PlayerType,
  Tick,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  InfluenceAim,
  InfluenceBlock,
  InfluenceKind,
  InfluenceOrder,
  isOwnInfluence,
} from "@sovnation/engine-api/game/Influences";
import {
  INFLUENCE_REST_TICKS,
  INFLUENCE_SAFE_TICKS,
  raiseAfter,
  repeatFactor,
  takesAPlace,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Game, Player } from "../Game";
import { bountyKind, payForCountry, payForLand } from "./Bounty";
import { cyberKind } from "./Cyberattack";
import { embargoKind } from "./Embargo";
import { guerrillaKind } from "./Guerrilla";
import type { Influence, InfluenceOf } from "./InfluenceBook";
import { mercenariesKind } from "./Mercenaries";
import { mobilizationKind } from "./Mobilization";

/**
 * SovNation "Influence": orders, and what runs each tick. Each kind has its
 * own file; this one holds what they share: who may be touched, the price,
 * the pause after, and who is told what.
 *
 * Nobody is ever told who ordered anything. So nothing here may declare a
 * war, change a relation, own a unit or an attack in its author's name, or
 * name them in a message to someone else. A peace or an alliance doesn't
 * stop it either, neither before nor after: that would tell who it was.
 */
export interface InfluenceRules<K extends InfluenceKind> {
  /** What this order would do; the shared refusals were looked at before. */
  aim(ask: InfluenceAsk): Aimed;
  /** It was paid for: starts it. */
  begin(ask: InfluenceAsk, aimed: Aimed, paid: number): void;
  /** Once a tick while it runs. */
  tick(mg: Game, influence: InfluenceOf<K>): void;
  /**
   * Its time is up, or it was cut short (`broken`: by someone): puts
   * everything back.
   */
  finish(mg: Game, influence: InfluenceOf<K>, broken: boolean): void;
}

export interface InfluenceAsk {
  mg: Game;
  author: Player;
  /** Whom it is on: the author, for what one does to oneself. */
  target: Player;
  tile: TileRef | null;
  gold: number;
  /**
   * Ordered from the test panel: costs nothing, never waits (no truce, no
   * pause after the last one) and doesn't raise the price of the next one.
   */
  free: boolean;
  /**
   * What the price is multiplied by: for ordering it again and again, and
   * for whatever was done to that country lately.
   */
  factor: number;
}

/** What a kind says of an order. */
export interface Aimed {
  block: InfluenceBlock | null;
  until?: Tick;
  price: number;
  tile: TileRef | null;
  size: number;
  /** Small id of the country it falls on, when that isn't the target. */
  on?: number;
  /** Gold it takes each second it runs. */
  perSecond?: number;
}

/** Asked for each time: these files know each other. */
function rulesOf(kind: InfluenceKind): InfluenceRules<InfluenceKind> {
  const rules: { [K in InfluenceKind]: InfluenceRules<K> } = {
    mercenaries: mercenariesKind,
    embargo: embargoKind,
    guerrilla: guerrillaKind,
    mobilization: mobilizationKind,
    bounty: bountyKind,
    cyberattack: cyberKind,
  };
  return rules[kind] as unknown as InfluenceRules<InfluenceKind>;
}

/** What `order` of `author` would do now: its price, or why it can't be. */
export function aimInfluence(
  mg: Game,
  author: Player,
  order: InfluenceOrder,
  free = false,
): InfluenceAim {
  return resolve(mg, author, order, free).aim;
}

function resolve(
  mg: Game,
  author: Player,
  order: InfluenceOrder,
  free: boolean,
): { aim: InfluenceAim; ask: InfluenceAsk | null; aimed: Aimed | null } {
  const { kind } = order;
  const aim: InfluenceAim = {
    kind,
    target: 0,
    block: null,
    until: 0,
    price: 0,
    tile: null,
    size: 0,
    perSecond: 0,
  };
  const no = (block: InfluenceBlock, until = 0) => ({
    aim: { ...aim, block, until },
    ask: null,
    aimed: null,
  });
  const own = isOwnInfluence(kind);
  const target = own ? author : countryOf(mg, order.target);
  if (target === null || !author.isAlive() || !target.isAlive()) {
    return no("no_target");
  }
  const tile =
    order.tile !== null && mg.isValidRef(order.tile) ? order.tile : null;
  const book = mg.influences();
  const now = mg.ticks();
  const ask: InfluenceAsk = {
    mg,
    author,
    target,
    tile,
    gold: Math.floor(order.gold),
    free,
    // One's own defence costs no more for having been struck.
    factor: own
      ? repeatFactor(book.usesOf(author.smallID()), kind, now)
      : raiseAfter(
          book.recentAgainst(author.smallID(), target.smallID(), kind, now),
        ),
  };
  aim.target = target.smallID();
  const shared = own ? null : sharedBlock(mg, author, target, free);
  if (shared !== null) {
    return no(shared);
  }
  const aimed = rulesOf(kind).aim(ask);
  aim.price = free ? 0 : aimed.price;
  aim.tile = aimed.tile;
  aim.size = aimed.size;
  aim.target = aimed.on ?? aim.target;
  aim.perSecond = free ? 0 : (aimed.perSecond ?? 0);
  const waits = !free && !mg.config().cheatApplies("ready", author);
  const safe = waits ? book.safeUntil(target.smallID(), kind) : 0;
  const place =
    waits && takesAPlace(kind) ? book.placeFrom(target.smallID(), now) : 0;
  if (safe > now) {
    aim.block = "sheltered";
    aim.until = safe;
  } else if (place > now && aimed.block !== "running") {
    aim.block = "crowded";
    aim.until = place;
  } else if (aimed.block !== null) {
    aim.block = aimed.block;
    aim.until = aimed.until ?? 0;
  } else if (!free && author.gold() < BigInt(aim.price)) {
    aim.block = "gold";
  }
  return { aim, ask, aimed };
}

/** Who can't be touched by anything of the kind, whatever it is. */
function sharedBlock(
  mg: Game,
  author: Player,
  target: Player,
  free: boolean,
): InfluenceBlock | null {
  if (author === target || author.isOnSameTeam(target)) return "no_target";
  if (target.type() === PlayerType.Bot) return "no_target";
  if (mg.config().cheatShields(target, author)) return "no_target";
  return target.isImmune() && !free ? "truce" : null;
}

function countryOf(mg: Game, id: string | null): Player | null {
  return id !== null && mg.hasPlayer(id) ? mg.player(id) : null;
}

/**
 * Carries out `order` if it can be, and takes its price. Returns what came
 * of it: `block` is null when it was done.
 */
export function orderInfluence(
  mg: Game,
  author: Player,
  order: InfluenceOrder,
  free = false,
): InfluenceAim {
  const { aim, ask, aimed } = resolve(mg, author, order, free);
  if (aim.block !== null || ask === null || aimed === null) return aim;
  const paid = free ? 0 : takeGold(mg, author, aim.price);
  rulesOf(order.kind).begin(ask, aimed, paid);
  if (order.kind !== "bounty" && !free) {
    mg.influences().noteUse(author.smallID(), order.kind, mg.ticks());
    if (takesAPlace(order.kind)) noteBlow(mg, author, ask.target);
  }
  return aim;
}

/** What `author` just did to `target` holds a place there, and is counted. */
function noteBlow(mg: Game, author: Player, target: Player): void {
  const book = mg.influences();
  const on = book.on(target.smallID());
  if (on.length === 0) return;
  const { kind, until } = on[on.length - 1];
  book.noteBlow({
    kind,
    author: author.smallID(),
    target: target.smallID(),
    tick: mg.ticks(),
    until: until + INFLUENCE_REST_TICKS,
  });
}

/**
 * `gold` of a person's leaves for an influence. Their purse says so at once
 * on their own screen, and little by little on the others'.
 */
export function takeGold(mg: Game, author: Player, gold: number): number {
  const paid = Number(author.removeGold(BigInt(gold)));
  veil(mg, author, paid);
  return paid;
}

/** Their own gold back: no income, so nothing a rival's table would show. */
export function refund(mg: Game, author: Player, gold: number): void {
  if (gold <= 0) return;
  author.setGold(author.gold() + BigInt(gold));
  veil(mg, author, -gold);
}

function veil(mg: Game, author: Player, gold: number): void {
  if (author.type() === PlayerType.Human) {
    mg.influences().veil(author.smallID(), gold);
  }
}

/** Its author pays no longer: only mercenaries can be sent away. */
export function stopInfluence(mg: Game, author: Player, id: number): void {
  const influence = mg.influences().byID(id);
  if (influence?.kind !== "mercenaries") return;
  if (influence.author !== author.smallID()) return;
  endInfluence(mg, influence);
}

/**
 * How many things are done to a person at once, whoever ordered them; 0 for
 * a nation. What nations order is capped by it (nation/NationInfluence.ts).
 */
export function influencesOnPerson(mg: Game, target: number): number {
  const player = mg.playerBySmallID(target);
  if (!player.isPlayer() || (player as Player).type() !== PlayerType.Human) {
    return 0;
  }
  const book = mg.influences();
  let count = book.sealed.filter((s) => s.target === target).length;
  for (const i of book.on(target)) if (!isOwnInfluence(i.kind)) count++;
  return count;
}

/** Once a tick, after every execution (GameImpl.executeNextTick). */
export function runInfluences(mg: Game): void {
  const book = mg.influences();
  if (book.isEmpty()) return;
  book.tidy(mg.ticks());
  bountyKind.post(mg);
  if (book.takeUntold()) {
    for (const influence of book.running()) tell(mg, influence, "running");
  }
  for (const influence of book.running()) {
    const target = mg.playerBySmallID(influence.target);
    if (mg.ticks() >= influence.until || !target.isPlayer()) {
      endInfluence(mg, influence);
    } else {
      rulesOf(influence.kind).tick(mg, influence);
    }
  }
}

/** Ends `influence` now; `broken` when someone put an end to it. */
export function endInfluence(
  mg: Game,
  influence: Influence,
  broken = false,
): void {
  const book = mg.influences();
  if (book.byID(influence.id) === null) return;
  rulesOf(influence.kind).finish(mg, influence, broken);
  book.remove(influence);
  const pause = INFLUENCE_SAFE_TICKS[influence.kind];
  // A guerrilla is on the invader, the pause after it is for who rose.
  const who =
    influence.kind === "guerrilla" ? influence.author : influence.target;
  if (pause > 0) book.leaveAlone(who, influence.kind, mg.ticks() + pause);
  tell(mg, influence, broken ? "broken" : "ended");
}

/**
 * `taker` took `tile` from `loser` (GameImpl.conquer): asked for every tile
 * of every war, so it only looks up what may run there.
 */
export function landTaken(
  mg: Game,
  taker: Player,
  loser: Player,
  tile: TileRef,
): void {
  const book = mg.influences();
  if (loser.type() !== PlayerType.Bot) {
    book.lostLand.lost(loser.smallID(), tile, mg.ticks());
  }
  const bounty = book.find(loser.smallID(), "bounty");
  if (bounty !== null) payForLand(bounty, taker, tile);
}

/** `taker` brought `loser` down (GameImpl.conquerPlayer). */
export function countryTaken(mg: Game, taker: Player, loser: Player): void {
  const bounty = mg.influences().find(loser.smallID(), "bounty");
  if (bounty !== null) payForCountry(mg, bounty, taker);
}

/** Tells every screen that `influence` began, or is over. */
export function tell(
  mg: Game,
  influence: Influence,
  event: InfluenceUpdate["event"],
): void {
  const update: InfluenceUpdate = {
    type: GameUpdateType.Influence,
    event,
    id: influence.id,
    kind: influence.kind,
    target: influence.target,
  };
  // The land they rise on; once it is over, what they took back.
  if (influence.kind === "guerrilla" && event !== "broken") {
    update.tiles = influence.groups.flatMap((g) => (g.chased ? [] : g.tiles));
  }
  mg.addUpdate(update);
}

/** The people an influence is news for, told in a line of their feed. */
export function say(
  mg: Game,
  to: Player | null,
  key: string,
  params: Record<string, string | number> = {},
  about?: Player,
  tile?: TileRef,
): void {
  if (to !== null && to.type() !== PlayerType.Human) return;
  mg.displayMessage(
    `events_display.${key}`,
    MessageType.INFLUENCE,
    to?.id() ?? null,
    undefined,
    about === undefined ? params : { ...params, name: about.displayName() },
    undefined,
    about?.id(),
    tile,
  );
}
