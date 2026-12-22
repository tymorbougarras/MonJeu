import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  BOUNTY_DELAY_SPREAD,
  BOUNTY_DELAY_TICKS,
  BOUNTY_MIN,
  bountyClaimTiles,
  bountyPot,
  INFLUENCE_TICKS,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Game, Player } from "../Game";
import { noteGift } from "../WonderState";
import { capitalOf } from "./Cyberattack";
import { endInfluence, InfluenceRules, say, tell } from "./Influence";
import type { Bounty, SealedBounty } from "./InfluenceBook";

/**
 * SovNation "Mise à prix": gold on a country's head. Everybody sees the sum,
 * nobody sees who put it there. Each tile taken from it pays a share at
 * once, to anyone, until the sum is gone or its time is up; whoever brings
 * the country down takes what is left. The rest goes back to who paid.
 *
 * Several people can put gold on the same head: it is one sum, and its time
 * starts again. A tile pays once: two friends can't trade the same land back
 * and forth to empty it.
 */

/** What was won is handed over this often: a rain of coins, not of numbers. */
const PAY_TICKS = 10;

export const bountyKind: InfluenceRules<"bounty"> & {
  post(mg: Game): void;
} = {
  aim({ target, gold }) {
    const price = Math.max(BOUNTY_MIN, gold);
    return {
      block: gold < BOUNTY_MIN ? "too_little" : null,
      price,
      tile: null,
      size: bountyClaimTiles(target.numTilesOwned()),
    };
  },

  /** Posted a few seconds later: nobody can match the two. A test is at once. */
  begin({ mg, author, target, gold, free }, _aimed, paid) {
    const book = mg.influences();
    const now = mg.ticks();
    const put = free ? gold : paid;
    if (put <= 0) return;
    const spread = (book.newID() * 7 + now) % BOUNTY_DELAY_SPREAD;
    const delay = free ? 0 : BOUNTY_DELAY_TICKS + spread;
    book.sealed.push({
      author: author.smallID(),
      target: target.smallID(),
      gold: bountyPot(put),
      paid,
      at: now + delay,
    });
  },

  /** Posts the bounties whose time has come. */
  post(mg) {
    const book = mg.influences();
    if (book.sealed.length === 0) return;
    const due = book.sealed.filter((s) => s.at <= mg.ticks());
    if (due.length === 0) return;
    book.sealed = book.sealed.filter((s) => s.at > mg.ticks());
    for (const sealed of due) postBounty(mg, sealed);
  },

  tick(mg, bounty) {
    const target = mg.playerBySmallID(bounty.target) as Player;
    // Down without a taker (the clock, the rot): nobody earned the rest.
    if (!target.isAlive() || (bounty.pot <= 0 && bounty.due.length === 0)) {
      endInfluence(mg, bounty);
      return;
    }
    if (mg.ticks() % PAY_TICKS === 0) handOver(mg, bounty);
  },

  finish(mg, bounty) {
    handOver(mg, bounty);
    const target = mg.playerBySmallID(bounty.target) as Player;
    for (const { taker, gold } of bounty.won) {
      const hunter = mg.playerBySmallID(taker);
      if (!hunter.isPlayer()) continue;
      const sum = { gold: renderNumber(gold) };
      say(mg, hunter as Player, "bounty_won", sum, target);
    }
    giveBack(mg, bounty, target);
  },
};

function postBounty(mg: Game, sealed: SealedBounty): void {
  const book = mg.influences();
  const target = mg.playerBySmallID(sealed.target);
  const author = mg.playerBySmallID(sealed.author);
  if (!target.isPlayer() || !(target as Player).isAlive()) {
    // Dead in the meantime: nothing was posted, nothing is kept.
    if (author.isPlayer()) refund(mg, author as Player, sealed.paid);
    return;
  }
  const victim = target as Player;
  const now = mg.ticks();
  const running = book.find(sealed.target, "bounty");
  const bounty: Bounty = running ?? {
    kind: "bounty",
    id: book.newID(),
    author: sealed.author,
    target: sealed.target,
    since: now,
    until: 0,
    paid: 0,
    tile: capitalOf(mg, victim),
    pot: 0,
    perTile: 0,
    stakes: [],
    counted: new Set(),
    due: [],
    won: [],
  };
  bounty.until = now + INFLUENCE_TICKS.bounty;
  bounty.tile = capitalOf(mg, victim);
  bounty.paid += sealed.paid;
  bounty.pot += sealed.gold;
  bounty.stakes.push({ author: sealed.author, gold: sealed.gold });
  bounty.perTile = Math.ceil(
    bounty.pot / bountyClaimTiles(victim.numTilesOwned()),
  );
  if (running === null) book.add(bounty);
  book.changed(bounty);
  tell(mg, bounty, running === null ? "began" : "raised");
  const gold = renderNumber(bounty.pot);
  say(mg, victim, "bounty_on_you", { gold });
  for (const other of mg.players()) {
    if (other !== victim && hears(mg, bounty, other, victim)) {
      say(mg, other, "bounty_posted", { gold }, victim);
    }
  }
}

/**
 * Whether `other` is told of a price on `victim`'s head: people who could go
 * for it, and whoever paid. Nations put several a minute on each other, and
 * the ranking lists them all; one on a person is news for everyone.
 */
function hears(
  mg: Game,
  bounty: Bounty,
  other: Player,
  victim: Player,
): boolean {
  return (
    other.type() === PlayerType.Human &&
    (victim.type() === PlayerType.Human ||
      bounty.stakes.some((s) => s.author === other.smallID()) ||
      mg.wars().atWar(other, victim) ||
      other.nearby().includes(victim))
  );
}

/** `taker` took `tile` from a country (GameImpl.conquer). */
export function payForLand(bounty: Bounty, taker: Player, tile: TileRef): void {
  // Mercenaries and tribes have no use for gold: that land pays nobody.
  if (bounty.pot <= 0 || taker.type() === PlayerType.Bot) return;
  if (bounty.counted.has(tile)) return;
  bounty.counted.add(tile);
  const gold = Math.min(bounty.perTile, bounty.pot);
  bounty.pot -= gold;
  owe(bounty, taker.smallID(), gold, tile);
}

/** `taker` brought the whole country down: what is left is theirs. */
export function payForCountry(mg: Game, bounty: Bounty, taker: Player): void {
  if (taker.type() !== PlayerType.Bot && bounty.pot > 0) {
    owe(bounty, taker.smallID(), bounty.pot, null);
    bounty.pot = 0;
  }
  endInfluence(mg, bounty);
}

function owe(
  bounty: Bounty,
  taker: number,
  gold: number,
  tile: TileRef | null,
): void {
  const due = bounty.due.find((d) => d.taker === taker);
  if (due === undefined) {
    bounty.due.push({ taker, gold, tile });
  } else {
    due.gold += gold;
    due.tile = tile ?? due.tile;
  }
}

/** Hands over what was won since the last time, on the land it was won on. */
function handOver(mg: Game, bounty: Bounty): void {
  if (bounty.due.length === 0) return;
  for (const { taker, gold, tile } of bounty.due) {
    const hunter = mg.playerBySmallID(taker);
    if (!hunter.isPlayer()) continue;
    grant(mg, hunter as Player, gold, tile);
    const won = bounty.won.find((w) => w.taker === taker);
    if (won === undefined) bounty.won.push({ taker, gold });
    else won.gold += gold;
  }
  bounty.due = [];
  mg.influences().changed(bounty);
}

/** What nobody claimed goes back to whoever put it, each their share. */
function giveBack(mg: Game, bounty: Bounty, target: Player): void {
  if (bounty.pot <= 0) return;
  let total = 0;
  for (const { gold } of bounty.stakes) total += gold;
  const shares = new Map<number, number>();
  for (const { author, gold } of bounty.stakes) {
    const share = Math.floor((bounty.pot * gold) / total);
    shares.set(author, (shares.get(author) ?? 0) + share);
  }
  for (const [id, share] of shares) {
    const author = mg.playerBySmallID(id);
    if (!author.isPlayer()) continue;
    refund(mg, author as Player, share);
    const gold = { gold: renderNumber(share) };
    say(mg, author as Player, "bounty_unclaimed", gold, target);
  }
  bounty.pot = 0;
}

/** Their own gold back: no income, so nothing a rival's table would show. */
function refund(_mg: Game, author: Player, gold: number): void {
  if (gold > 0) author.setGold(author.gold() + BigInt(gold));
}

/** A wonder pays on what a country earns, not on a price put by a friend. */
function grant(mg: Game, to: Player, gold: number, tile: TileRef | null): void {
  if (gold <= 0) return;
  to.addGold(BigInt(gold), tile ?? undefined);
  if (mg.config().wonders()) noteGift(mg, to, BigInt(gold));
}
