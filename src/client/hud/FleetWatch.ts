import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { badgeClock } from "../components/EffectBadge";
import { translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";
import type { InfluenceBadge } from "./InfluenceBadges";

/** What the engine says to who has lost their last port (LostFleet.ts). */
const NO_PORT = "events_display.fleet_without_port";

const FLEET = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
] as const;

/**
 * SovNation: my fleet has no port left, and its crews scuttle it in a while.
 * The line that says so rolls off the feed long before: a badge counts the
 * time left, until I have a port again or no ship.
 */
export class FleetWatch {
  private until = 0;
  private total = 0;

  /** To read at each tick: the news is only there for one. */
  badge(game: GameView, me: PlayerView): InfluenceBadge | null {
    const news =
      game.updatesSinceLastTick?.()?.[GameUpdateType.DisplayEvent] ?? [];
    for (const { message, playerID, params } of news) {
      if (message !== NO_PORT || playerID !== me.smallID()) continue;
      const seconds = Number(params?.seconds ?? 0);
      this.until = game.ticks() + seconds * 10;
      // Told again before the end: the rim goes on from where it was.
      this.total = Math.max(this.total, seconds);
    }
    const left = (this.until - game.ticks()) / 10;
    if (
      left <= 0 ||
      me.units(UnitType.Port).length > 0 ||
      me.units(...FLEET).length === 0
    ) {
      this.until = 0;
      this.total = 0;
      return null;
    }
    return {
      id: -1,
      kind: "fleet",
      icon: "warship",
      tone: "bad",
      left,
      total: this.total,
      said: badgeClock(left),
      name: translateText("influence.name.fleet"),
      todo: translateText("influence.todo_fleet"),
    };
  }
}
