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
    const now = game.ticks();
    const news = game.updatesSinceLastTick()?.[GameUpdateType.Influence] ?? [];
    let changed = this.look(game, news.length > 0);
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

  private look(game: GameView, news: boolean): boolean {
    let changed = news;
    for (const player of game.playerViews()) {
      const now = player.influence();
      if (now === (this.shown.get(player.smallID()) ?? null)) continue;
      changed = true;
      if (now === null) this.shown.delete(player.smallID());
      else this.shown.set(player.smallID(), now);
    }
    if (!changed) return false;
    const own = game.myPlayer()?.influence()?.own ?? [];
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
      if (!running.has(v.id)) v.endedTick ??= game.ticks();
    }
    return true;
  }

  private told(update: InfluenceUpdate, now: number): boolean {
    const visual = this.visuals.get(update.id);
    if (visual === undefined) return false;
    // The land they rise on, then the land that went back to its owner.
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
