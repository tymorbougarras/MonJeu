import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { isFarmland } from "@sovnation/engine-lib/game/Climate";
import {
  type ActiveWorldEvent,
  inWorldEvent,
  WORLD_EVENTS,
  type WorldEventInfo,
  WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { OfIconName } from "../../components/OfIcon";
import { renderDecimal, renderPercent } from "../../Utils";
import type { GameView } from "../../view";
import type { SeasonEvent } from "../../view/SeasonEvents";
import { line, say, type Line, type Look } from "./Look";
import { isRiver } from "./Where";

const ICONS: Readonly<Record<string, OfIconName>> = {
  pirates: "skull",
  sea_storm: "storm",
  hurricane: "hurricane",
  heatwave: "heat",
  drought: "drought",
  dry_river: "drought",
  flood: "flood",
  great_cold: "cold",
  earthquake: "quake",
  volcano: "cloud",
  forest_fire: "fire-wild",
  resource_boom: "trend-up",
  epidemic: "virus",
  port_strike: "megaphone",
  tsunami: "waves",
  sandstorm: "wind",
  sea_ice: "snowflake",
  coup: "megaphone",
  new_deposit: "diamond",
  locusts: "beetle",
};

/**
 * The events that rage at a tile now, and matter there: a drought is told on
 * land, and on the rivers it has emptied; a cold wave where the water froze.
 */
export function eventsAt(game: GameView, tile: TileRef): ActiveWorldEvent[] {
  const map = game as unknown as GameMap;
  const now = game.ticks();
  const land = game.isLand(tile);
  return game.worldEvents.all().filter((event) => {
    // One that hits everyone has no place.
    if (event.radius === 0) return false;
    const { surface, water } = WORLD_EVENTS[event.kind];
    if (water === "dry" && !land && !game.isDryRiver(tile)) return false;
    if (water === "ice" && (land || !game.isSolidIce(tile))) return false;
    if (surface === "land" && water !== "dry" && !land) return false;
    if (event.kind === WorldEventKind.Pirates && land) return false;
    return inWorldEvent(map, event, tile, now);
  });
}

/** Whether something is grown there. */
const isField = (game: GameView, tile: TileRef): boolean =>
  isFarmland(game as unknown as GameMap, tile, game.config().polarClimate());

/** Seconds until that tick. */
const until = (game: GameView, tick: number): number =>
  Math.max(1, Math.ceil((tick - game.ticks()) / 10));

/** What has a river out of its bed: told of its banks, not of its water. */
function highWater(game: GameView, tile: TileRef): SeasonEvent | null {
  if (!isRiver(game, tile)) return null;
  const [x, y] = [game.x(tile), game.y(tile)];
  for (const [dx, dy] of BANKS) {
    if (!game.isValidCoord(x + dx, y + dy)) continue;
    const event = game.seasonEventAt(game.ref(x + dx, y + dy));
    if (event?.kind === "flood" || event?.kind === "monsoon") return event;
  }
  return null;
}

/** From the middle of a river, one to three tiles wide, to its banks. */
const BANKS = [
  [-2, 0],
  [2, 0],
  [0, -2],
  [0, 2],
] as const;

/** The disasters and the windfalls that reach this spot, and what they do. */
export function eventLines({ game, tile }: Look): {
  lines: Line[];
  more: Line[];
} {
  const lines: Line[] = [];
  const more: Line[] = [];
  const land = game.isLand(tile);
  const rains = land ? game.seasonEventAt(tile) : highWater(game, tile);
  if (rains !== null && (!land || rains.kind === "monsoon")) {
    const rest = { tone: "bad", left: until(game, rains.until) } as const;
    lines.push(
      land
        ? line("flood", "event.monsoon", {}, rest)
        : line("flood", "sea.high", {}, rest),
    );
  }
  for (const { kind, endAt } of eventsAt(game, tile)) {
    const info = WORLD_EVENTS[kind];
    const key = info.water === "dry" && !land ? "dry_river" : info.key;
    const tone = info.positive === true ? "good" : "bad";
    const left = until(game, endAt);
    lines.push(
      line(ICONS[key] ?? "warning", `event.${key}`, {}, { tone, left }),
    );
    if (key === "dry_river") lines.push(line("army", "sea.dry_ways"));
    const does = effectsOf(info, land, land && isField(game, tile));
    if (does.length > 0) more.push({ icon: "info", text: does.join(", ") });
  }
  return { lines, more };
}

/** What an event does there, from its own figures, in a few words each. */
export function effectsOf(
  info: WorldEventInfo,
  land: boolean,
  field: boolean,
): string[] {
  const does: string[] = [];
  const percent = (share: number) => renderPercent(Math.round(share * 100));
  const { incomeLoss = 0, regenLoss, troopLoss, armySpeed } = info;
  if (land) {
    if (incomeLoss > 0) does.push(say("does.gold", { n: percent(incomeLoss) }));
    if (incomeLoss < 0) {
      does.push(say("does.more_gold", { n: percent(-incomeLoss) }));
    }
    if (info.resourceBoost !== undefined) {
      does.push(
        say("does.sites", { times: renderDecimal(info.resourceBoost, 1) }),
      );
    }
    if (field && info.ruinsHarvest === true) does.push(say("does.harvest"));
    if (info.stopsSites !== undefined) {
      does.push(
        info.stopsSites.includes(UnitType.LumberCamp)
          ? say("does.stops_woods")
          : say("does.stops_fields"),
      );
    }
    if (regenLoss !== undefined) {
      does.push(say("does.recruits", { n: percent(regenLoss) }));
    }
    if (troopLoss !== undefined) {
      does.push(say("does.soldiers", { n: percent(troopLoss) }));
    }
    if (armySpeed !== undefined) {
      does.push(say("does.march", { times: renderDecimal(1 / armySpeed, 1) }));
    }
    if (info.groundsAir === true) does.push(say("does.planes"));
    if (info.closesPorts === true) does.push(say("does.ports"));
    return does;
  }
  if (info.shipDamage !== undefined) does.push(say("does.ships"));
  if (info.tradeShipLossOdds !== undefined) does.push(say("does.merchants"));
  if (info.transportLoss !== undefined) does.push(say("does.boats"));
  // From the carriers too.
  if (info.groundsAir === true) does.push(say("does.planes"));
  return does;
}

/** What falls from the sky: only to be looked at, and so it says. */
export function skyLines({ view, x, y }: Look): Line[] {
  const sky = view?.skyAt(x, y) ?? null;
  if (sky === null) return [];
  if (sky.falls !== "none") {
    const icon = ({ rain: "rain", snow: "snow", storm: "storm" } as const)[
      sky.falls
    ];
    return [line(icon, `sky.${sky.falls}`, {}, { tone: "quiet" })];
  }
  if (sky.aurora) return [line("sparkle", "sky.aurora", {}, { tone: "quiet" })];
  return [];
}
