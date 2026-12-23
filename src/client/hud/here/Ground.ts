import type { GameMap } from "@sovnation/engine-api/game/GameMap";
import { TerrainType } from "@sovnation/engine-api/game/GameTypes";
import {
  fieldMarchCost,
  GROUND_RULES,
  isFarmland,
} from "@sovnation/engine-lib/game/Climate";
import {
  fullResourceRegions,
  RESOURCE_TYPES,
  resourceAreaAt,
  RESOURCES,
} from "@sovnation/engine-lib/game/Resources";
import { Ground, ticksUntilChange } from "@sovnation/engine-lib/game/Seasons";
import { worldEventArmySpeed } from "@sovnation/engine-lib/game/WorldEvents";
import { capital } from "../../story/Countries";
import { renderDecimal, renderPercent } from "../../Utils";
import type { GameView, PlayerView } from "../../view";
import { unitTypeName } from "../BuildCategories";
import { roundNumber } from "../BuildFacts";
import { isReplay, line, say, type Line, type Look, type Sheet } from "./Look";
import { isSight, nameOf, natureOf, treeLine } from "./Nature";
import { eventLines, skyLines } from "./Weather";
import { inlandWater, isRiver, whereIs } from "./Where";

/** A change of the ground farther off than this is not told (seconds). */
const SOON = 600;

/**
 * The ground itself: what it is, what it does to armies, the weather over it.
 * There is always one: it is what the card says when nothing else is there.
 */
export function groundAt(look: Look): Sheet {
  const { game, tile } = look;
  const land = game.isLand(tile);
  const where = whereIs(game, tile);
  const owner = game.owner(tile);
  const { lines, more } = groundLines(look);
  const seen = natureOf(look);
  const wild = seen === null ? null : nameOf(seen);
  const tree = treeLine(seen);
  if (tree !== null) lines.push(tree);
  const dry = !land && game.isDryRiver(tile);
  const river = dry || isRiver(game, tile);
  // What the rules know of the spot.
  const plain = land
    ? say(`land.${reliefOf(game, look)}`)
    : river
      ? say(`sea.${dry ? "dry" : inlandWater(game, tile)}`)
      : where === null
        ? say(game.isOcean(tile) ? "sea.sea" : "sea.inland")
        : capital(where);
  return {
    key: land ? "ground" : "sea",
    icon: land
      ? game.hasFallout(tile)
        ? "fallout"
        : game.terrainType(tile) === TerrainType.Plains
          ? seen?.wood
            ? "tree"
            : "leaf"
          : "terrain"
      : game.isSolidIce(tile)
        ? "snowflake"
        : dry
          ? "drought"
          : "waves",
    // "Forêt de chênes et de hêtres", and beside it what the rules know.
    title: wild ?? plain,
    kind: wild !== null ? plain : undefined,
    owner: owner.isPlayer() ? (owner as PlayerView) : null,
    // A famous place says by its name where it is: no city beside it.
    where: (land || river) && !(seen && isSight(seen)) ? where : null,
    lines,
    more,
  };
}

function reliefOf(game: GameView, { tile }: Look): string {
  if (game.isImpassable(tile)) return "impassable";
  switch (game.terrainType(tile)) {
    case TerrainType.Mountain:
      return "mountain";
    case TerrainType.Highland:
      return "highland";
    default:
      return "plain";
  }
}

/** What the ground and the weather do there, the gravest first. */
export function groundLines(look: Look): { lines: Line[]; more: Line[] } {
  const { game, tile } = look;
  const events = eventLines(look);
  const sky = skyLines(look);
  const own = game.isLand(tile) ? landLines(look) : seaLines(look);
  return {
    lines: [...events.lines, ...own.lines, ...sky],
    more: [...events.more, ...own.more],
  };
}

/** Seconds until the season makes something else of the spot, if soon. */
function untilChange({ game, tile }: Look): number | null {
  const config = game.config();
  if (!config.seasons()) return null;
  const ticks = ticksUntilChange(
    game as unknown as GameMap,
    tile,
    game.ticks(),
    config.seasonShift(),
  );
  return ticks === null ? null : Math.ceil(ticks / 10);
}

function landLines(look: Look): { lines: Line[]; more: Line[] } {
  const { game, me, tile } = look;
  const map = game as unknown as GameMap;
  const config = game.config();
  const lines: Line[] = [];
  const more: Line[] = [];
  if (game.isImpassable(tile)) {
    return { lines: [line("lock", "land.no_way")], more };
  }
  if (game.hasFallout(tile)) {
    lines.push(line("fallout", "land.fallout", {}, { tone: "bad" }));
  }
  if (!isReplay(game) && game.isKeptDry(tile)) {
    lines.push(line("military-bridge", "land.kept_dry", {}, { tone: "good" }));
  }
  const left = untilChange(look);
  const ground = config.groundAt(map, tile, game.ticks());
  const { loss, slow } = GROUND_RULES[ground];
  const params = {
    slow: renderDecimal(slow, 1),
    loss: renderPercent(Math.round((loss - 1) * 100)),
  };
  if (ground === Ground.Polar) {
    lines.push(line("snowflake", "land.polar", params, { tone: "warn" }));
  } else if (ground === Ground.Snow) {
    lines.push(line("snow", "land.snow", params, { tone: "warn", left }));
  } else if (ground === Ground.Mud) {
    lines.push(line("mud", "land.mud", params, { tone: "warn", left }));
  } else if (left !== null && left <= SOON) {
    const next = config.groundAt(map, tile, game.ticks() + left * 10);
    if (next === Ground.Snow || next === Ground.Mud) {
      more.push(
        next === Ground.Snow
          ? line("snow", "land.snow_soon", {}, { left })
          : line("mud", "land.mud_soon", {}, { left }),
      );
    }
  }
  if (ground === Ground.Polar || ground === Ground.Snow) {
    more.push(line("hourglass", "land.slower", params));
  }
  if (game.owner(tile) === me) {
    const pace = worldEventArmySpeed(
      map,
      game.worldEvents.all(),
      tile,
      game.ticks(),
    );
    const times = fieldMarchCost(map, tile, ground) / pace;
    if (times > 1.1) {
      more.push(line("army", "land.march", { times: renderDecimal(times, 1) }));
    }
  }
  // What can be built there: only the owner cares, or whoever may take it.
  if (config.resourceRegions()) {
    for (const type of RESOURCE_TYPES) {
      const region = resourceAreaAt(map, type, tile);
      if (region < 0 || config.isUnitDisabled(type)) continue;
      const full = fullResourceRegions(map, type, game.units(type), true);
      if (full.has(region)) continue;
      if (RESOURCES[type].coastal && !game.isShore(tile)) continue;
      lines.push(
        line("gold", "land.resource", {
          site: unitTypeName(type),
          gold: roundNumber(RESOURCES[type].goldPerTick * 600),
        }),
      );
      break;
    }
  }
  if (game.owner(tile) === me && isFarmland(map, tile, config.polarClimate())) {
    more.push(line("field", "land.farm"));
  }
  return { lines, more };
}

function seaLines(look: Look): { lines: Line[]; more: Line[] } {
  const { game, tile } = look;
  const map = game as unknown as GameMap;
  const config = game.config();
  if (!config.seasons()) return { lines: [], more: [] };
  // What an event froze or emptied is told with it (Weather.ts).
  if (game.isDryRiver(tile)) return { lines: [], more: [] };
  const wintry = config.groundAt(map, tile, game.ticks()) === Ground.Snow;
  if (game.isSolidIce(tile)) {
    // The ice of a cold wave lasts as long as it does.
    const own = wintry && game.seasonEventAt(tile)?.kind !== "cold_wave";
    const left = own ? untilChange(look) : null;
    return {
      lines: [line("snowflake", "sea.ice", {}, { tone: "warn", left })],
      more: [line("army", "sea.on_foot"), line("explosion", "sea.break")],
    };
  }
  // Frozen by the calendar, and yet no ice: something broke it.
  if (wintry) return { lines: [line("waves", "sea.broken")], more: [] };
  const left = untilChange(look);
  return left !== null && left <= SOON
    ? { lines: [], more: [line("snowflake", "sea.ice_soon", {}, { left })] }
    : { lines: [], more: [] };
}
