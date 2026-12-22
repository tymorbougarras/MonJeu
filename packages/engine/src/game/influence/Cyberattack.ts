import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CYBER_TARGETS,
  CYBER_WAVE_TICKS,
  INFLUENCE_TICKS,
  influencePrice,
  poweredBuildings,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { Game, Player } from "../Game";
import { InfluenceRules, say, tell } from "./Influence";
import type { InfluenceOf } from "./InfluenceBook";

/**
 * SovNation "Cyberattaque": a country goes dark, from its capital to its
 * borders, and comes back the same way. Every building that needs power
 * stops: silos and anti-missiles, coastal guns, airports, ports, factories,
 * farms, towns. Nobody dies of it, and soldiers still defend.
 *
 * A building it switches off is off exactly as after an EMP missile
 * (Unit.disable): it looks the same, says so in the same way, and is left
 * alone by EMP missiles for a while afterwards.
 */

/** Once the wave has passed: how often it looks for new buildings. */
const LOOK_TICKS = 5;

export const cyberKind: InfluenceRules<"cyberattack"> = {
  aim({ mg, target, factor }) {
    const running = mg.influences().find(target.smallID(), "cyberattack");
    const size = poweredBuildings(target);
    return {
      block:
        running !== null ? "running" : size === 0 ? "nothing_to_stop" : null,
      until: running?.until,
      price: influencePrice("cyberattack", target, factor),
      tile: null,
      size,
    };
  },

  begin({ mg, author, target }, aimed, paid) {
    const from = capitalOf(mg, target);
    let reach = 1;
    for (const building of target.units(CYBER_TARGETS)) {
      const d2 = mg.euclideanDistSquared(from, building.tile());
      reach = Math.max(reach, Math.sqrt(d2));
    }
    const now = mg.ticks();
    const attack = {
      kind: "cyberattack" as const,
      id: mg.influences().newID(),
      author: author.smallID(),
      target: target.smallID(),
      since: now,
      until: now + CYBER_WAVE_TICKS + INFLUENCE_TICKS.cyberattack,
      paid,
      from,
      reach,
    };
    mg.influences().add(attack);
    tell(mg, attack, "began");
    say(mg, target, "cyberattack_on_you", {
      count: aimed.size,
      seconds: INFLUENCE_TICKS.cyberattack / 10,
    });
  },

  tick(mg, attack) {
    const elapsed = mg.ticks() - attack.since;
    if (elapsed > CYBER_WAVE_TICKS && elapsed % LOOK_TICKS !== 0) return;
    const target = mg.playerBySmallID(attack.target) as Player;
    for (const building of target.units(CYBER_TARGETS)) {
      // Struck, captured, still being built or off already: it is out of
      // service anyway, and is looked at again when it comes back.
      if (building.isUnderConstruction()) continue;
      const delay = waveDelay(mg, attack, building.tile());
      if (delay > elapsed) continue;
      const left = delay + INFLUENCE_TICKS.cyberattack - elapsed;
      if (left > 0) building.disable(left);
    }
  },

  finish(mg, attack) {
    say(mg, mg.playerBySmallID(attack.target) as Player, "cyberattack_over");
  },
};

/** Ticks after the start when the dark, then the light, gets to `tile`. */
function waveDelay(
  mg: Game,
  attack: InfluenceOf<"cyberattack">,
  tile: TileRef,
): number {
  const d = Math.sqrt(mg.euclideanDistSquared(attack.from, tile));
  const share = Math.min(1, d / attack.reach);
  return Math.floor(share * CYBER_WAVE_TICKS);
}

/**
 * Where a country is run from: its town nearest to where it began, else its
 * oldest building, else where it began.
 */
export function capitalOf(mg: Game, player: Player): TileRef {
  const start = player.spawnTile();
  let best: TileRef | null = null;
  let bestD = Infinity;
  for (const city of player.units(UnitType.City)) {
    if (start === undefined) return city.tile();
    const d = mg.euclideanDistSquared(start, city.tile());
    if (d < bestD) {
      best = city.tile();
      bestD = d;
    }
  }
  if (best !== null) return best;
  const building = player.units(CYBER_TARGETS)[0];
  if (building !== undefined) return building.tile();
  if (start !== undefined && mg.owner(start) === player) return start;
  for (const tile of player.borderTiles()) return tile;
  return start ?? 0;
}
