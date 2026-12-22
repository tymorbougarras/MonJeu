import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { PlayerID } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import {
  type ActiveWorldEvent,
  WORLD_EVENTS,
} from "@sovnation/engine-lib/game/WorldEvents";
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
 * minutes, and what ruined the harvests of the year. A look at two short lists
 * a tick.
 */
export class HereLog {
  private readonly paid = new Map<TileRef, Entry>();
  private readonly blights = new Map<number, ActiveWorldEvent>();
  /** The tick it began to write at. */
  since: number | null = null;

  constructor(private readonly game: GameView) {}

  /** Once a tick, after the view has it. */
  tick(): void {
    const { game } = this;
    // The replay viewer has neither, and hands each update out only once.
    if (game.worldEvents === undefined) return;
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
    for (const event of game.worldEvents.all()) {
      if (WORLD_EVENTS[event.kind].ruinsHarvest !== true) continue;
      if (now >= event.startAt) this.blights.set(event.id, event);
    }
    for (const [id, { startAt }] of this.blights) {
      if (now - startAt > YEAR_TICKS) this.blights.delete(id);
    }
  }

  /** The droughts, floods and fires of the last twelve months. */
  ruins(): Iterable<ActiveWorldEvent> {
    return this.blights.values();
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
}

/** Empties the pages gone by since its last sum. */
function turnTo(entry: Entry, page: number): void {
  const gone = Math.min(PAGES, page - entry.page);
  for (let i = 1; i <= gone; i++) entry.gold[(entry.page + i) % PAGES] = 0;
  entry.page = page;
}
