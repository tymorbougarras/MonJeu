import {
  snapshotType,
  zInt,
  zNum,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";

/** Ticks between two decay steps of the recent counts. */
export const LEDGER_STEP_TICKS = 100;

/** Each step keeps this share of the recent counts: they halve in 5 minutes (30 steps). */
const LEDGER_STEP_KEEP = 0.9771599684342459;

/** Recent counts below this are forgotten. */
const LEDGER_FORGET = 0.5;

/** Small ids fit 12 bits (see GameImpl.addRestoredPlayer). */
const ID_SPAN = 4096;

/**
 * SovNation: who took land from whom. Every tile a player conquers from
 * another player counts once (GameImpl.conquer), and it is remembered two
 * ways: for good (`total`, to judge how a war went) and as a recent count
 * that halves every 5 minutes (`recent`, a grudge that fades).
 *
 * The nations read it for the rapport de force (nation/NationStance.ts): a
 * grudge against whoever took their land, and fear of whoever has taken
 * the most land from anyone lately.
 */
export class ConquestLedger {
  /** victim * ID_SPAN + taker → recent tiles taken. */
  private recent = new Map<number, number>();
  /** victim * ID_SPAN + taker → tiles taken, ever. */
  private total = new Map<number, number>();
  /** taker → recent tiles taken from anyone. */
  private seized = new Map<number, number>();
  /** The tick the recent counts were last decayed to. */
  private stepTick = 0;

  /** `taker` took one tile from `victim` (both small ids) at `tick`. */
  record(taker: number, victim: number, tick: number): void {
    this.catchUp(tick);
    const key = victim * ID_SPAN + taker;
    this.recent.set(key, (this.recent.get(key) ?? 0) + 1);
    this.total.set(key, (this.total.get(key) ?? 0) + 1);
    this.seized.set(taker, (this.seized.get(taker) ?? 0) + 1);
  }

  /** Tiles `taker` took from `victim` lately (halving every 5 minutes). */
  recentTaken(victim: number, taker: number, tick: number): number {
    this.catchUp(tick);
    return this.recent.get(victim * ID_SPAN + taker) ?? 0;
  }

  /** Who took the most land from `victim` lately, beyond what `victim` took
   *  back from them (a small id), or null when nobody did. */
  invaderOf(victim: number, tick: number): number | null {
    this.catchUp(tick);
    let invader: number | null = null;
    let most = 0;
    for (const [key, tiles] of this.recent) {
      if (Math.floor(key / ID_SPAN) !== victim) continue;
      const taker = key % ID_SPAN;
      const net = tiles - (this.recent.get(taker * ID_SPAN + victim) ?? 0);
      if (net > most) {
        most = net;
        invader = taker;
      }
    }
    return invader;
  }

  /** Tiles `taker` ever took from `victim`. */
  totalTaken(victim: number, taker: number): number {
    return this.total.get(victim * ID_SPAN + taker) ?? 0;
  }

  /** Tiles `taker` took from anyone lately (halving every 5 minutes). */
  recentSeized(taker: number, tick: number): number {
    this.catchUp(tick);
    return this.seized.get(taker) ?? 0;
  }

  /** The player who took the most land from others lately, and how much. */
  topConqueror(tick: number): { smallID: number; tiles: number } | null {
    this.catchUp(tick);
    let best: { smallID: number; tiles: number } | null = null;
    // Map order is insertion order, the same on every client; ties keep the first.
    for (const [smallID, tiles] of this.seized) {
      if (best === null || tiles > best.tiles) best = { smallID, tiles };
    }
    return best;
  }

  /** Forgets a player that left the game. */
  forget(smallID: number): void {
    this.seized.delete(smallID);
    for (const key of [...this.recent.keys()]) {
      if (Math.floor(key / ID_SPAN) === smallID || key % ID_SPAN === smallID) {
        this.recent.delete(key);
      }
    }
  }

  private catchUp(tick: number): void {
    if (tick - this.stepTick < LEDGER_STEP_TICKS) return;
    let steps = Math.floor((tick - this.stepTick) / LEDGER_STEP_TICKS);
    this.stepTick += steps * LEDGER_STEP_TICKS;
    // Past ~150 steps everything is forgotten anyway.
    steps = Math.min(steps, 200);
    let keep = 1;
    for (let i = 0; i < steps; i++) keep *= LEDGER_STEP_KEEP;
    decay(this.recent, keep);
    decay(this.seized, keep);
  }

  snapshot(): ConquestLedgerState {
    return {
      stepTick: this.stepTick,
      recent: [...this.recent],
      total: [...this.total],
      seized: [...this.seized],
    };
  }

  restoreSnapshot(s: ConquestLedgerState): void {
    this.stepTick = s.stepTick;
    this.recent = new Map(s.recent);
    this.total = new Map(s.total);
    this.seized = new Map(s.seized);
  }
}

function decay(counts: Map<number, number>, keep: number): void {
  for (const [key, value] of counts) {
    const next = value * keep;
    if (next < LEDGER_FORGET) counts.delete(key);
    else counts.set(key, next);
  }
}

const ConquestLedgerStateSchema = z.object({
  stepTick: zInt(),
  recent: z.array(z.tuple([zInt(), zNum()])),
  total: z.array(z.tuple([zInt(), zInt()])),
  seized: z.array(z.tuple([zInt(), zNum()])),
});
export type ConquestLedgerState = z.infer<typeof ConquestLedgerStateSchema>;

export const ConquestLedgerSnapshot = snapshotType({
  name: "ConquestLedger",
  version: 1,
  schema: ConquestLedgerStateSchema,
});
