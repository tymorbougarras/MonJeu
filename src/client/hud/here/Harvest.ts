import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import {
  GROWING_TICKS,
  HARVEST_GOLD,
  harvestDay,
  isGrowing,
} from "@sovnation/engine-lib/game/Harvest";
import { YEAR_TICKS, yearTickAt } from "@sovnation/engine-lib/game/Seasons";
import {
  inWorldEvent,
  WORLD_EVENT_FIRST_SECONDS,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { GameView, UnitView } from "../../view";
import { roundNumber } from "../BuildFacts";
import type { HereLog } from "./HereLog";
import { line, type Line, type Look } from "./Look";

/**
 * When a farm is harvested next and what for (engine-lib/game/Harvest.ts).
 * The engine keeps the list of the harvests that were ruined: this side works
 * it out from the events it saw, and gives no sum when it has not watched
 * long enough to know.
 */
export function harvestLine(farm: UnitView, look: Look): Line | null {
  const { game, log } = look;
  if (!game.config().seasons() || log === null) return null;
  const now = game.ticks();
  const day = dayOf(game, farm);
  const wait = ticksTo(game, day, now);
  const left = Math.ceil(wait / 10);
  if (isRuined(game, log, farm, day)) {
    return line("field", "farm.ruined", {}, { tone: "bad" });
  }
  const sown = now + wait - GROWING_TICKS;
  const watched = Math.max(sown, WORLD_EVENT_FIRST_SECONDS * 10);
  if (sown <= now && (log.since ?? now) > watched) {
    return line("field", "farm.next", {}, { left });
  }
  const gold = roundNumber(HARVEST_GOLD * farm.level());
  return line("field", "farm.harvest", { gold }, { left });
}

const dayOf = (game: GameView, farm: UnitView): number =>
  harvestDay(game as unknown as GameMap, farm.tile(), farm.id());

/** Ticks from `from` to the next time the year is at `day`. */
function ticksTo(game: GameView, day: number, from: number): number {
  const wait = day - yearTickAt(from, game.config().seasonShift());
  return wait <= 0 ? wait + YEAR_TICKS : wait;
}

function isRuined(
  game: GameView,
  log: HereLog,
  farm: UnitView,
  day: number,
): boolean {
  const shift = game.config().seasonShift();
  for (const event of log.ruins()) {
    const at = event.startAt;
    if (farm.createdAt() > at || !isGrowing(day, at, shift)) continue;
    // That harvest came and went: the next one is not ruined by it.
    if (game.ticks() > at + ticksTo(game, day, at)) continue;
    if (inWorldEvent(game as unknown as GameMap, event, farm.tile(), at)) {
      return true;
    }
  }
  return false;
}
