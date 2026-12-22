import { NationMind, NationMindView } from "@sovnation/engine-api/Cheats";
import {
  PlayerType,
  TerraNullius,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { Attack, Game, Player } from "../../game/Game";
import { isGreatPower } from "../nation/GreatPowers";
import { weighPeace } from "../nation/NationPeace";
import { nationExecution } from "./CheatLand";

/** Countries a nation's thoughts are shown about. */
const VIEWS_SHOWN = 6;
const TICKS_PER_SECOND = 10;

/**
 * What a country has and what its nation has in mind, for the test panel.
 * Only reads: asking changes nothing in the game.
 */
export function nationMind(mg: Game, player: Player): NationMind {
  const config = mg.config();
  return {
    thinks: thoughts(mg, player),
    frozen: config.isCheatFrozen(player),
    gold: Number(player.gold()),
    troops: player.troops(),
    maxTroops: config.maxTroops(player),
    troopRate: config.troopIncreaseRate(player) * TICKS_PER_SECOND,
    tiles: player.numTilesOwned(),
    attacks: player.outgoingAttacks().map((a) => strength(a, a.target())),
    attackedBy: player.incomingAttacks().map((a) => strength(a, a.attacker())),
    units: Object.values(UnitType)
      .map((type) => ({ type, count: player.unitCount(type) }))
      .filter((u) => u.count > 0),
    shadows: mg
      .influences()
      .running()
      .filter(
        (i) => i.author === player.smallID() || i.target === player.smallID(),
      )
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        by: i.author,
        on: i.target,
        until: i.until,
      })),
  };
}

function strength(attack: Attack, other: Player | TerraNullius) {
  return { player: other.smallID(), troops: attack.troops() };
}

function thoughts(mg: Game, player: Player): NationMind["thinks"] {
  const mind = nationExecution(mg, player)?.mind() ?? null;
  if (mind === null) return null;
  const { stance, savings } = mind;
  const goal = savings.goal();
  const me = mg.players().find((p) => p.type() === PlayerType.Human);
  const views: NationMindView[] = mg
    .players()
    .filter((p) => p !== player && p.type() !== PlayerType.Bot)
    .map((p) => ({
      player: p.smallID(),
      atWar: stance.atWarWith(p) || mg.wars().atWar(player, p),
      grudge: stance.grudge(p),
      fear: Math.min(1, stance.fear(p)),
    }))
    .filter((v) => v.atWar || v.grudge > 0.02 || v.fear > 0.02)
    .sort((a, b) => weight(b) - weight(a))
    .slice(0, VIEWS_SHOWN);
  return {
    temperament: stance.temperament(),
    power: isGreatPower(mg, player),
    tired: stance.tiredness(),
    saving:
      goal === null
        ? null
        : {
            unit: goal,
            price: Number(mg.unitInfo(goal).cost(mg, player)),
            aside: Number(savings.nukeFund()),
          },
    views,
    peace:
      me === undefined || me === player || mg.wars().atPeace(me, player)
        ? null
        : answer(weighPeace(mg, player, me, stance)),
  };
}

function weight(v: NationMindView): number {
  return (v.atWar ? 10 : 0) + v.grudge + v.fear;
}

function answer(mind: ReturnType<typeof weighPeace>) {
  return { accept: mind.score > 0, lean: mind.lean, reason: mind.reason };
}
