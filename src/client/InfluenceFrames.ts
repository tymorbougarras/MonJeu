import {
  GameUpdateType,
  type InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceView,
  PlayerInfluence,
} from "@sovnation/engine-api/game/Influences";
import type { InfluenceVisual } from "./render/types";
import type { GameView } from "./view";

/** One that is over stays in the list this long, for its last picture. */
const LINGER_TICKS = 40;

/** What it asks of a game, or of one that is being watched again. */
export interface InfluenceNews {
  tick: number;
  /** Everybody the simulation knows, the grey armies too: a guerrilla may
   *  rise on land they took. */
  players: Iterable<{ smallID: number; influence: PlayerInfluence | null }>;
  /** What happened at that tick. */
  news: readonly InfluenceUpdate[];
  /** The ones this player ordered. */
  own: readonly { id: number }[];
}

/**
 * SovNation: what the map draws of every influence under way, put together
 * from what each country shows (PlayerView.influence) and the news of the
 * tick. Nothing here says who ordered one, unless it was this player.
 */
export class InfluenceFrames {
  private visuals = new Map<number, InfluenceVisual>();
  /** What each country showed last: the same object until it changed. */
  private shown = new Map<number, PlayerInfluence>();

  /** The whole list when it changed since the last call, else null. */
  next(game: GameView): InfluenceVisual[] | null {
    return this.follow({
      tick: game.ticks(),
      players: game.armyViews().map((p) => ({
        smallID: p.smallID(),
        influence: p.influence(),
      })),
      news: game.updatesSinceLastTick()?.[GameUpdateType.Influence] ?? [],
      own: game.myPlayer()?.influence()?.own ?? [],
    });
  }

  /** The same, for one that isn't played. */
  follow(at: InfluenceNews): InfluenceVisual[] | null {
    const { tick: now, news } = at;
    let changed = this.look(at);
    for (const update of news) {
      changed = this.told(update, now) || changed;
    }
    for (const [id, v] of this.visuals) {
      if (v.endedTick === null || now - v.endedTick <= LINGER_TICKS) continue;
      this.visuals.delete(id);
      changed = true;
    }
    return changed ? [...this.visuals.values()].map((v) => ({ ...v })) : null;
  }

  /** Forgets everything: what comes next is another moment of the game. */
  clear(): void {
    this.visuals.clear();
    this.shown.clear();
  }

  private look({ tick, players, news, own }: InfluenceNews): boolean {
    let changed = news.length > 0;
    for (const { smallID, influence: now } of players) {
      if (now === (this.shown.get(smallID) ?? null)) continue;
      changed = true;
      if (now === null) this.shown.delete(smallID);
      else this.shown.set(smallID, now);
    }
    if (!changed) return false;
    const mine = new Set(own.map((i) => i.id));
    const running = new Set<number>();
    for (const [target, { on }] of this.shown) {
      for (const i of on) {
        running.add(i.id);
        const before = this.visuals.get(i.id);
        this.visuals.set(i.id, visualOf(i, target, mine.has(i.id), before));
      }
    }
    for (const v of this.visuals.values()) {
      if (!running.has(v.id)) v.endedTick ??= tick;
    }
    return true;
  }

  private told(update: InfluenceUpdate, now: number): boolean {
    const visual = this.visuals.get(update.id);
    if (visual === undefined) return false;
    // The land they rise on, what is left of it when some were chased off,
    // then the land that went back to its owner.
    if (update.tiles !== undefined) visual.tiles = update.tiles;
    if (update.event === "ended" || update.event === "broken") {
      visual.endedTick = now;
      visual.broken = update.event === "broken";
    }
    return true;
  }
}

function visualOf(
  i: InfluenceView,
  target: number,
  yours: boolean,
  before: InfluenceVisual | undefined,
): InfluenceVisual {
  return {
    id: i.id,
    kind: i.kind,
    target,
    startTick: i.since,
    endTick: i.until,
    endedTick: null,
    broken: false,
    tile: i.tile,
    tiles: before?.tiles ?? null,
    other: i.other,
    progress: i.progress / 1000,
    pot: i.pot,
    yours,
  };
}
