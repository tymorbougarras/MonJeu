import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { PlayerID } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type WorldEventUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type { GameView } from "../../view";

/** Ticks of one page of the book, and how many pages are kept. */
const PAGE = 600;
const PAGES = 5;

interface Entry {
  /** Who was paid there: a building taken starts a page of its own. */
  who: PlayerID;
  /** The page the last sum is on. */
  page: number;
  gold: number[];
}

/** What a place brought, and in how many minutes. */
export interface Earned {
  gold: number;
  minutes: number;
}

/**
 * What the card writes down as the game goes, because nothing else keeps it:
 * the gold that ships, planes and trains paid at each building in the last
 * minutes, and the world events under way. A look at two short lists a tick.
 */
export class HereLog {
  private readonly paid = new Map<TileRef, Entry>();
  private readonly going = new Map<number, WorldEventUpdate>();
  private since: number | null = null;

  constructor(private readonly game: GameView) {}

  /** Once a tick, after the view has it. */
  tick(): void {
    const { game } = this;
    const now = game.ticks();
    this.since ??= now;
    const updates = game.updatesSinceLastTick();
    if (updates === null) return;
    const page = Math.floor(now / PAGE);
    for (const { tile, player, gold } of updates[GameUpdateType.BonusEvent] ??
      []) {
      if (gold <= 0) continue;
      let entry = this.paid.get(tile);
      if (entry?.who !== player) {
        entry = { who: player, page, gold: Array(PAGES).fill(0) };
        this.paid.set(tile, entry);
      }
      turnTo(entry, page);
      entry.gold[page % PAGES] += gold;
    }
    for (const event of updates[GameUpdateType.WorldEvent] ?? []) {
      this.going.set(event.id, event);
    }
    for (const [id, { endAt }] of this.going) {
      if (now >= endAt) this.going.delete(id);
    }
  }

  /**
   * The gold `who` was paid at `tile` in the last five minutes, or since the
   * card began to count. Null in the first minute: too early to say.
   */
  earned(tile: TileRef, who: PlayerID): Earned | null {
    if (this.since === null) return null;
    const now = this.game.ticks();
    const page = Math.floor(now / PAGE);
    // The whole pages before this one, and what this one has so far.
    const from = Math.max(this.since, (page - PAGES + 1) * PAGE);
    const minutes = Math.round((now - from) / PAGE);
    if (minutes < 1) return null;
    const entry = this.paid.get(tile);
    if (entry?.who !== who) return { gold: 0, minutes };
    turnTo(entry, page);
    return { gold: entry.gold.reduce((a, b) => a + b, 0), minutes };
  }

  /** The world events that rage at `tile` now. */
  eventsAt(tile: TileRef): WorldEventUpdate[] {
    const { game } = this;
    const now = game.ticks();
    return [...this.going.values()].filter(
      ({ startAt, endAt, radius, tile: middle }) =>
        now >= startAt &&
        now < endAt &&
        radius > 0 &&
        game.euclideanDistSquared(middle, tile) <= radius * radius,
    );
  }
}

/** Empties the pages gone by since its last sum. */
function turnTo(entry: Entry, page: number): void {
  const gone = Math.min(PAGES, page - entry.page);
  for (let i = 1; i <= gone; i++) entry.gold[(entry.page + i) % PAGES] = 0;
  entry.page = page;
}
