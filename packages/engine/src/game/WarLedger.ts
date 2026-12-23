import { PlayerType, Tick } from "@sovnation/engine-api/game/GameTypes";
import {
  snapshotType,
  zInt,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type { Game, Player } from "./Game";

/** A war with no hostile act for this long (ticks) is over by itself. */
export const WAR_IDLE_TICKS = 600;

/** Wars, offers and peaces are looked at once every this many ticks. */
const SWEEP_TICKS = 10;

/** Small ids fit 12 bits (see GameImpl.addRestoredPlayer). */
const ID_SPAN = 4096;

/** A war between two countries, as one of them sees it. */
export interface War {
  /** The tick of its first hostile act. */
  since: Tick;
  /** The tick of its last hostile act, or of an attack still running. */
  last: Tick;
  /** Small id of the country that struck first. */
  startedBy: number;
  /** Tiles `a` took from `b` since it began. */
  takenByA: number;
  /** Tiles `b` took from `a` since it began. */
  takenByB: number;
}

/** An offer of peace waiting for its answer. */
export interface PeaceOffer {
  from: number;
  to: number;
  at: Tick;
}

/** What two countries remember of the peaces they signed. */
export interface PeaceRecord {
  /** How many they signed. */
  signed: number;
  /** The tick the last one began. */
  since: Tick;
  /** The tick the last one ends, or ended. */
  until: Tick;
}

/** What a sweep found finished, for Peace.ts to tell. */
export interface SweepResult {
  /** Real wars that nobody fights any more: land was taken, or they lasted. */
  wars: { a: number; b: number }[];
  offers: PeaceOffer[];
  peaces: { a: number; b: number }[];
}

interface WarRow {
  since: Tick;
  last: Tick;
  startedBy: number;
  /** Tiles the country of the lower small id took, then the other. */
  takenByLow: number;
  takenByHigh: number;
}

/**
 * SovNation: the one record of who is at war with whom, and who made peace.
 *
 * A war starts with the first hostile act between two countries: an attack,
 * a boat, a plane, a strike or a bomb sent at the other. Each later act and
 * each tile taken keeps it going, and so does an attack still running. It
 * ends WAR_IDLE_TICKS after the last one, or when both sign a peace.
 * Tribes wage no wars: their land is there to be taken.
 *
 * This only remembers. What a peace does to the troops, ships and bombs
 * under way is in Peace.ts; nobody can be attacked while it holds
 * (PlayerImpl.canAttackPlayer).
 */
export class WarLedger {
  private wars = new Map<number, WarRow>();
  private pacts = new Map<number, PeaceRecord>();
  /** Pairs whose peace holds: kept apart, it is asked very often. */
  private atPeaceKeys = new Set<number>();
  /** from * ID_SPAN + to → the tick of an offer waiting for its answer. */
  private offers = new Map<number, Tick>();
  /** from * ID_SPAN + to → the tick the last offer was turned down. */
  private refusals = new Map<number, Tick>();
  /** Bumped when anything a player's screen shows of it changes. */
  private version_ = 0;

  /** `attacker` did something hostile to `victim`. */
  hostile(attacker: Player, victim: Player, tick: Tick): void {
    if (attacker === victim) return;
    if (attacker.type() === PlayerType.Bot || victim.type() === PlayerType.Bot)
      return;
    const key = pairKey(attacker.smallID(), victim.smallID());
    const war = this.wars.get(key);
    if (war !== undefined) {
      war.last = tick;
      return;
    }
    this.wars.set(key, {
      since: tick,
      last: tick,
      startedBy: attacker.smallID(),
      takenByLow: 0,
      takenByHigh: 0,
    });
    this.version_++;
  }

  /** A tile changed hands: it counts for the war there is, and starts none. */
  tileTaken(taker: number, victim: number, tick: Tick): void {
    if (this.wars.size === 0) return;
    const war = this.wars.get(pairKey(taker, victim));
    if (war === undefined) return;
    war.last = tick;
    if (taker < victim) war.takenByLow++;
    else war.takenByHigh++;
  }

  /** The war between `a` and `b`, or null when there is none. */
  between(a: Player, b: Player): War | null {
    const war = this.wars.get(pairKey(a.smallID(), b.smallID()));
    if (war === undefined) return null;
    const aIsLow = a.smallID() < b.smallID();
    return {
      since: war.since,
      last: war.last,
      startedBy: war.startedBy,
      takenByA: aIsLow ? war.takenByLow : war.takenByHigh,
      takenByB: aIsLow ? war.takenByHigh : war.takenByLow,
    };
  }

  atWar(a: Player, b: Player): boolean {
    return this.wars.has(pairKey(a.smallID(), b.smallID()));
  }

  /** Minutes the war between `a` and `b` has lasted, 0 without one. */
  minutes(a: Player, b: Player, tick: Tick): number {
    const war = this.wars.get(pairKey(a.smallID(), b.smallID()));
    return war === undefined ? 0 : (tick - war.since) / 600;
  }

  /** Small ids of everyone `player` is at war with. */
  enemiesOf(player: Player): number[] {
    return this.partners(this.wars, player.smallID());
  }

  // ---------------------------------------------------------------- peace

  /** Whether a peace the two signed holds. */
  atPeace(a: Player, b: Player): boolean {
    if (this.atPeaceKeys.size === 0) return false;
    return this.atPeaceKeys.has(pairKey(a.smallID(), b.smallID()));
  }

  /** The tick the peace between `a` and `b` ends, 0 when there is none. */
  peaceUntil(a: Player, b: Player): Tick {
    const key = pairKey(a.smallID(), b.smallID());
    return this.atPeaceKeys.has(key) ? this.pacts.get(key)!.until : 0;
  }

  /** The tick the peace between `a` and `b` began, or null when none holds. */
  peaceSince(a: Player, b: Player): Tick | null {
    const key = pairKey(a.smallID(), b.smallID());
    return this.atPeaceKeys.has(key) ? this.pacts.get(key)!.since : null;
  }

  /** Small ids of everyone `player` has a peace with. */
  peacesOf(player: Player): number[] {
    return this.partners(this.atPeaceKeys, player.smallID());
  }

  /** The peaces `a` and `b` signed so far, or null. */
  pastPeaces(a: Player, b: Player): PeaceRecord | null {
    return this.pacts.get(pairKey(a.smallID(), b.smallID())) ?? null;
  }

  /** Both agreed: their war is over and neither may start one until `until`. */
  sign(a: Player, b: Player, tick: Tick, until: Tick): void {
    const key = pairKey(a.smallID(), b.smallID());
    const signed = this.pacts.get(key)?.signed ?? 0;
    this.pacts.set(key, { signed: signed + 1, since: tick, until });
    this.atPeaceKeys.add(key);
    this.wars.delete(key);
    for (const way of [offerKey(a, b), offerKey(b, a)]) {
      this.offers.delete(way);
      this.refusals.delete(way);
    }
    this.version_++;
  }

  /** The test panel's war: whatever the two signed holds no more. */
  tearUp(a: Player, b: Player): void {
    if (!this.atPeaceKeys.delete(pairKey(a.smallID(), b.smallID()))) return;
    this.version_++;
  }

  // --------------------------------------------------------------- offers

  offer(from: Player, to: Player, tick: Tick): void {
    this.offers.set(offerKey(from, to), tick);
    this.version_++;
  }

  /** The tick `from` offered `to` peace, or null when no offer waits. */
  offeredAt(from: Player, to: Player): Tick | null {
    return this.offers.get(offerKey(from, to)) ?? null;
  }

  /** Offers waiting for `player`'s answer, oldest first. */
  offersTo(player: Player): PeaceOffer[] {
    if (this.offers.size === 0) return [];
    const id = player.smallID();
    const out: PeaceOffer[] = [];
    for (const [key, at] of this.offers) {
      const to = key % ID_SPAN;
      if (to === id) out.push({ from: Math.floor(key / ID_SPAN), to, at });
    }
    return out;
  }

  /** The offer was turned down, or ran out. */
  refuse(from: Player, to: Player, tick: Tick): void {
    if (!this.offers.delete(offerKey(from, to))) return;
    this.refusals.set(offerKey(from, to), tick);
    this.version_++;
  }

  /** `from` may offer `to` peace again at once (the test panel). */
  forgetRefusal(from: Player, to: Player): void {
    if (this.refusals.delete(offerKey(from, to))) this.version_++;
  }

  /** The tick `to` last turned down an offer of `from`, or null. */
  refusedAt(from: Player, to: Player): Tick | null {
    return this.refusals.get(offerKey(from, to)) ?? null;
  }

  // ------------------------------------------------------------ over time

  /**
   * Keeps the wars where an attack still runs, and ends the wars, the offers
   * (after `offerTicks`) and the peaces whose time has come.
   */
  sweep(game: Game, offerTicks: Tick): SweepResult | null {
    const now = game.ticks();
    if (now % SWEEP_TICKS !== 0) return null;
    let result: SweepResult | null = null;
    const due = () => (result ??= { wars: [], offers: [], peaces: [] });
    for (const [key, war] of this.wars) {
      const low = game.playerBySmallID(Math.floor(key / ID_SPAN));
      const high = game.playerBySmallID(key % ID_SPAN);
      if (
        !low.isPlayer() ||
        !high.isPlayer() ||
        !low.isAlive() ||
        !high.isAlive() ||
        low.isFriendly(high)
      ) {
        this.wars.delete(key);
        this.version_++;
      } else if (attacks(low, high) || attacks(high, low)) {
        war.last = now;
      } else if (now - war.last > WAR_IDLE_TICKS) {
        this.wars.delete(key);
        this.version_++;
        const taken = war.takenByLow + war.takenByHigh;
        if (taken > 0 || war.last - war.since > WAR_IDLE_TICKS) {
          due().wars.push({ a: low.smallID(), b: high.smallID() });
        }
      }
    }
    for (const [key, at] of this.offers) {
      const from = Math.floor(key / ID_SPAN);
      const to = key % ID_SPAN;
      if (now - at < offerTicks && this.wars.has(pairKey(from, to))) continue;
      this.offers.delete(key);
      this.refusals.set(key, now);
      this.version_++;
      due().offers.push({ from, to, at });
    }
    for (const key of this.atPeaceKeys) {
      if (this.pacts.get(key)!.until > now) continue;
      this.atPeaceKeys.delete(key);
      this.version_++;
      due().peaces.push({
        a: Math.floor(key / ID_SPAN),
        b: key % ID_SPAN,
      });
    }
    return result;
  }

  /** Changes whenever a player's screen may have to (PlayerImpl). */
  version(): number {
    return this.version_;
  }

  private partners(keys: Iterable<number | [number, unknown]>, id: number) {
    const out: number[] = [];
    for (const entry of keys) {
      const key = typeof entry === "number" ? entry : entry[0];
      const low = Math.floor(key / ID_SPAN);
      const high = key % ID_SPAN;
      if (low === id) out.push(high);
      else if (high === id) out.push(low);
    }
    return out;
  }

  snapshot(): WarLedgerState {
    return {
      wars: [...this.wars].map(([key, war]) => ({ key, ...war })),
      pacts: [...this.pacts].map(([key, pact]) => ({ key, ...pact })),
      atPeace: [...this.atPeaceKeys],
      offers: [...this.offers],
      refusals: [...this.refusals],
      version: this.version_,
    };
  }

  restoreSnapshot(s: WarLedgerState): void {
    this.wars = new Map(s.wars.map(({ key, ...war }) => [key, war]));
    this.pacts = new Map(s.pacts.map(({ key, ...pact }) => [key, pact]));
    this.atPeaceKeys = new Set(s.atPeace.filter((k) => this.pacts.has(k)));
    this.offers = new Map(s.offers);
    this.refusals = new Map(s.refusals);
    this.version_ = s.version;
  }
}

/** One key for the pair, whoever is named first. */
function pairKey(a: number, b: number): number {
  return a < b ? a * ID_SPAN + b : b * ID_SPAN + a;
}

function offerKey(from: Player, to: Player): number {
  return from.smallID() * ID_SPAN + to.smallID();
}

function attacks(a: Player, b: Player): boolean {
  return a.outgoingAttacks().some((attack) => attack.target() === b);
}

const WarLedgerStateSchema = z.object({
  wars: z.array(
    z.object({
      key: zInt(),
      since: zInt(),
      last: zInt(),
      startedBy: zInt(),
      takenByLow: zInt(),
      takenByHigh: zInt(),
    }),
  ),
  pacts: z.array(
    z.object({ key: zInt(), signed: zInt(), since: zInt(), until: zInt() }),
  ),
  atPeace: z.array(zInt()),
  offers: z.array(z.tuple([zInt(), zInt()])),
  refusals: z.array(z.tuple([zInt(), zInt()])),
  version: zInt(),
});
export type WarLedgerState = z.infer<typeof WarLedgerStateSchema>;

export const WarLedgerSnapshot = snapshotType({
  name: "WarLedger",
  version: 1,
  schema: WarLedgerStateSchema,
});
