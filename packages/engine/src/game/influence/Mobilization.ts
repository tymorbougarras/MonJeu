import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_TICKS,
  influencePrice,
  isPeopled,
  LEVY_HOME_TICKS,
  LEVY_POUR_TICKS,
  LEVY_SHARE,
  townLevels,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { returnTroopsAt } from "../ArmyField";
import type { Attack, Game, Player, Unit } from "../Game";
import { capitalOf } from "./Cyberattack";
import { InfluenceRules, say, tell } from "./Influence";
import type { InfluenceOf } from "./InfluenceBook";

/**
 * SovNation "Mobilisation générale": a country calls its people to arms. Its
 * towns go dark and earn nothing, soldiers stream out of each one and walk
 * to the borders, then go home a minute later. The levy shares the losses of
 * the army it joined: what fell doesn't come home.
 *
 * It is a gift of time, not of soldiers: while it lasts the land pays
 * nothing, and the army is back to what it was at the end.
 */

/** Soldiers leave, and go home, a group at a time (ticks). */
const STEP_TICKS = 5;

export const mobilizationKind: InfluenceRules<"mobilization"> = {
  aim({ mg, author, factor }) {
    const running = mg.influences().find(author.smallID(), "mobilization");
    const levy = levyOf(mg, author);
    return {
      block: running !== null ? "running" : levy < 1 ? "no_city" : null,
      until: running?.until,
      price: influencePrice("mobilization", author, factor),
      tile: null,
      size: levy,
    };
  },

  begin({ mg, author }, _aimed, paid) {
    const now = mg.ticks();
    const levy = {
      kind: "mobilization" as const,
      id: mg.influences().newID(),
      author: author.smallID(),
      target: author.smallID(),
      since: now,
      until: now + INFLUENCE_TICKS.mobilization,
      paid,
      tile: capitalOf(mg, author),
      levy: levyOf(mg, author),
      raised: 0,
      back: 0,
      home: 0,
      army: 0,
    };
    mg.influences().add(levy);
    tell(mg, levy, "began");
  },

  tick(mg, levy) {
    const now = mg.ticks();
    if (now % STEP_TICKS !== 0) return;
    const player = mg.playerBySmallID(levy.target) as Player;
    const elapsed = now - levy.since;
    if (elapsed <= LEVY_POUR_TICKS + STEP_TICKS) {
      pour(mg, player, levy, Math.min(1, elapsed / LEVY_POUR_TICKS));
      levy.army = armyOf(player);
    } else if (levy.until - now <= LEVY_HOME_TICKS) {
      goHome(mg, player, levy, 1 - (levy.until - now) / LEVY_HOME_TICKS);
    }
  },

  finish(mg, levy) {
    const player = mg.playerBySmallID(levy.target) as Player;
    goHome(mg, player, levy, 1);
    say(mg, player, "mobilization_over");
  },
};

/** Soldiers the towns of `player` would send. */
function levyOf(mg: Game, player: Player): number {
  const levels = townLevels(player);
  if (levels === 0) return 0;
  const config = mg.config();
  const land = config.maxTroopsWithoutCities(player);
  // Towns without power feed nobody new, but their people are there.
  const fed =
    Math.max(config.maxTroops(player), config.maxTroopsWith(player, levels)) -
    land;
  return Math.floor(fed * LEVY_SHARE);
}

/** Whoever of its soldiers isn't at home: attacking, at sea or in the air. */
function away(player: Player): (Attack | Unit)[] {
  return [
    ...player.outgoingAttacks(),
    ...player.units(UnitType.TransportShip, UnitType.TransportPlane),
  ];
}

function armyOf(player: Player): number {
  let army = player.troops();
  for (const group of away(player)) army += group.troops();
  return army;
}

/**
 * `count` of them lay down their arms, the same share at home and in every
 * attack, boat and plane: an army that has all left to attack owes its levy
 * like any other, and leaves nobody's home empty for it.
 */
function disband(player: Player, count: number): void {
  const share = Math.min(1, count / Math.max(1, armyOf(player)));
  player.removeTroops(player.troops() * share);
  for (const group of away(player)) {
    const gone = Math.floor(group.troops() * share);
    if (gone > 0) group.setTroops(Math.max(1, group.troops() - gone));
  }
}

/**
 * `player` gave `troops` to a friend: they haven't fallen, so just as many
 * of the levy have to go home.
 */
export function levyGaveAway(mg: Game, player: Player, troops: number): void {
  const levy = mg.influences().find(player.smallID(), "mobilization");
  if (levy !== null) levy.army = Math.max(0, levy.army - troops);
}

/** Each town sends its part, up to `share` of the levy so far. */
function pour(
  mg: Game,
  player: Player,
  levy: InfluenceOf<"mobilization">,
  share: number,
): void {
  const due = Math.floor(levy.levy * share) - levy.raised;
  const towns = player.units(UnitType.City).filter(isPeopled);
  const levels = townLevels(player);
  if (due < 1 || levels === 0) return;
  for (const city of towns) {
    const soldiers = Math.floor((due * city.level()) / levels);
    returnTroopsAt(mg, player, city.tile(), soldiers);
    levy.raised += soldiers;
  }
  mg.influences().changed(levy);
}

/** Those still standing lay down their arms, up to `share` of them so far. */
function goHome(
  mg: Game,
  player: Player,
  levy: InfluenceOf<"mobilization">,
  share: number,
): void {
  if (levy.back === 0) {
    const standing = Math.min(1, armyOf(player) / Math.max(1, levy.army));
    levy.back = Math.floor(levy.raised * standing);
  }
  const due = Math.floor(levy.back * share) - levy.home;
  if (due < 1) return;
  disband(player, due);
  levy.home += due;
  mg.influences().changed(levy);
}

/**
 * Soldiers under arms who aren't of the army: they have a place in it as
 * long as the levy lasts. Null for a country at its normal pace.
 */
export function levyUnderArms(mg: Game, player: Player): number | null {
  const levy = mg.influences().find(player.smallID(), "mobilization");
  return levy === null ? null : standingLevy(levy);
}

export function standingLevy(levy: InfluenceOf<"mobilization">): number {
  return levy.back > 0 ? levy.back - levy.home : levy.raised;
}
