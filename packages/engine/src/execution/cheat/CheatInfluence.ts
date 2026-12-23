import type { CheatRefusal } from "@sovnation/engine-api/Cheats";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  type InfluenceBlock,
  type InfluenceKind,
  type InfluenceOrder,
} from "@sovnation/engine-api/game/Influences";
import {
  GUERRILLA_RADIUS,
  townLevels,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Game, Player } from "../../game/Game";
import { capitalOf } from "../../game/influence/Cyberattack";
import { orderInfluence } from "../../game/influence/Influence";
import { buildingAt, nearestTile, setDown } from "./CheatLand";
import { breakTies } from "./CheatStrikeExecution";

/** A click this far from a country is still about it. */
const CLICK_REACH = 12;
/** How far its border or its coast is looked for, for the mercenaries. */
const BORDER_REACH = 60;
/** How far from its heart a country is given its first town. */
const TOWN_REACH = 60;

/** Why it can't be, in the panel's words. */
const WHY: Readonly<Record<InfluenceBlock, CheatRefusal>> = {
  running: "under_way",
  too_many: "companies",
  not_a_border: "no_border",
  closed_ground: "no_border",
  nothing_to_stop: "no_power",
  // Fewer tiles there than fighters need to rise.
  nothing_lost: "needs_land",
  no_target: "no_target",
  // Seen to before the order is given, or never asked of a free one.
  no_city: "no_target",
  peace: "at_peace",
  truce: "no_target",
  sheltered: "no_target",
  crowded: "no_target",
  too_little: "no_target",
  gold: "no_target",
};

/**
 * SovNation: `author` does something in the shadows because the test panel
 * says so: free, at once, truce or not. It is given what it lacks for it: a
 * first town to raise soldiers from, land it is said to have just lost.
 */
export function castInfluence(
  mg: Game,
  author: Player,
  kind: InfluenceKind,
  tile: TileRef | null,
  gold: number,
): CheatRefusal | null {
  if (mg.inSpawnPhase()) return "spawning";
  if (!author.isAlive()) return "dead";
  const order: InfluenceOrder = { kind, target: null, tile: null, gold };
  if (kind === "mobilization") {
    if (townLevels(author) === 0 && !giveTown(mg, author)) return "taken";
    return cast(mg, author, order);
  }

  if (tile === null || !mg.isValidRef(tile)) return "bad_tile";
  if (mg.owner(tile) === author) return "own_land";
  const theirs = nearestTile(
    mg,
    tile,
    CLICK_REACH,
    (t) => mg.hasOwner(t) && mg.owner(t) !== author,
  );
  if (theirs === null) return "no_target";
  const target = mg.owner(theirs) as Player;
  if (kind === "guerrilla") {
    breakTies(mg, author, target);
    sayItWasLost(mg, author, target, theirs);
    return cast(mg, author, { ...order, tile: theirs });
  }
  if (target.type() === PlayerType.Bot) return "tribe";
  if (mg.config().cheatShields(target, author)) return "shielded";
  if (kind === "mercenaries") {
    order.tile = nearestTile(
      mg,
      theirs,
      BORDER_REACH,
      (t) => mg.owner(t) === target && mg.isBorder(t),
    );
  }
  return cast(mg, author, { ...order, target: target.id() });
}

function cast(
  mg: Game,
  author: Player,
  order: InfluenceOrder,
): CheatRefusal | null {
  const { block } = orderInfluence(mg, author, order, true);
  return block === null ? null : WHY[block];
}

/** Its first town, on its own land, as near its heart as there is room. */
function giveTown(mg: Game, player: Player): boolean {
  const spot = nearestTile(
    mg,
    capitalOf(mg, player),
    TOWN_REACH,
    (t) => mg.owner(t) === player && buildingAt(mg, t) === null,
  );
  return spot !== null && setDown(mg, player, UnitType.City, spot, 1) !== null;
}

/** All that `holder` has around `tile` counts as just taken from `loser`. */
function sayItWasLost(
  mg: Game,
  loser: Player,
  holder: Player,
  tile: TileRef,
): void {
  const { lostLand } = mg.influences();
  const [x0, y0] = [mg.x(tile), mg.y(tile)];
  const r = GUERRILLA_RADIUS;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      if (!mg.isValidCoord(x0 + dx, y0 + dy)) continue;
      const t = mg.ref(x0 + dx, y0 + dy);
      if (mg.owner(t) === holder) lostLand.lost(loser.smallID(), t, mg.ticks());
    }
  }
}
