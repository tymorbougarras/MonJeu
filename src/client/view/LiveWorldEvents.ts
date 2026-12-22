import {
  GameUpdateType,
  type GameUpdateViewData,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  type ActiveWorldEvent,
  type WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";

/**
 * SovNation: the world events this screen was told of and that are not over,
 * announced or raging, as the engine knows them (WorldEventState.ts). A game
 * resumed is told of those under way.
 */
export class LiveWorldEvents {
  private events: ActiveWorldEvent[] = [];

  update(gu: GameUpdateViewData): void {
    for (const u of gu.updates[GameUpdateType.WorldEvent] ?? []) {
      const known = this.events.find((e) => e.id === u.id);
      if (u.phase === WorldEventPhase.End) {
        if (known !== undefined) {
          this.events = this.events.filter((e) => e !== known);
        }
        continue;
      }
      if (known !== undefined) continue;
      const { id, region, tile, to, radius, startAt, endAt } = u;
      this.events = [
        ...this.events,
        {
          id,
          kind: u.kind as WorldEventKind,
          region,
          tile,
          to,
          radius,
          warnAt: Math.min(gu.tick, startAt),
          startAt,
          endAt,
        },
      ];
    }
    // Its end may have been missed.
    if (this.events.some((e) => e.endAt < gu.tick)) {
      this.events = this.events.filter((e) => e.endAt >= gu.tick);
    }
  }

  /** A new list whenever one comes or goes. */
  all(): readonly ActiveWorldEvent[] {
    return this.events;
  }
}
