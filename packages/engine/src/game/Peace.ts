import {
  MessageType,
  PeaceBlock,
  PeaceReason,
  PlayerType,
  Relation,
  Tick,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  PeaceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  PEACE_OFFER_TICKS,
  PEACE_RETRY_TICKS,
  PEACE_TICKS,
} from "@sovnation/engine-lib/game/Balance";
import { armyField } from "./ArmyField";
import { cancelNukesBetween } from "./CancelNukes";
import type { Game, Player } from "./Game";

/**
 * SovNation: a way out of a war without an alliance. Whoever is at war with
 * another country may offer it peace; if the other says yes, both stop at
 * once and neither can attack the other for PEACE_TICKS. Nothing can break
 * it before, and after it a new war is possible again.
 *
 * What stops the moment it is signed:
 *  - attacks end, their troops come home without a loss (AttackExecution);
 *  - columns marching to that front and gathering attacks turn back;
 *  - boats turn back, planes fly home with their troops (both check
 *    canAttackPlayer on arrival), landings are called off;
 *  - nukes and cruise missiles in flight between the two disappear;
 *  - blockades and tolls end (canAttackPlayer), and the embargo the war
 *    brought is lifted, with the one a nation had chosen (never a person's).
 */

/** Why `from` cannot offer `to` peace now, and until when; null if it can. */
export function peaceBlock(
  game: Game,
  from: Player,
  to: Player,
): { block: PeaceBlock; until: Tick } | null {
  const wars = game.wars();
  if (!wars.atWar(from, to) || !from.isAlive() || !to.isAlive()) {
    return { block: "not_at_war", until: 0 };
  }
  // They already offered it: offering back is saying yes.
  if (wars.offeredAt(to, from) !== null) return null;
  const offered = wars.offeredAt(from, to);
  if (offered !== null) {
    return { block: "waiting", until: offered + PEACE_OFFER_TICKS };
  }
  const refused = wars.refusedAt(from, to);
  if (refused !== null && game.ticks() - refused < PEACE_RETRY_TICKS) {
    return { block: "refused", until: refused + PEACE_RETRY_TICKS };
  }
  return null;
}

/** `from` offers `to` peace. False when it cannot (see peaceBlock). */
export function offerPeace(
  game: Game,
  from: Player,
  to: Player,
  reason?: PeaceReason,
): boolean {
  if (peaceBlock(game, from, to) !== null) return false;
  if (game.wars().offeredAt(to, from) !== null) {
    signPeace(game, to, from, reason);
    return true;
  }
  game.wars().offer(from, to, game.ticks());
  tell(game, "offer", from, to, game.ticks() + PEACE_OFFER_TICKS, reason);
  return true;
}

/** `to` answers the offer `from` made. False when there is none. */
export function answerPeace(
  game: Game,
  from: Player,
  to: Player,
  accept: boolean,
  reason?: PeaceReason,
): boolean {
  if (game.wars().offeredAt(from, to) === null) return false;
  if (accept) {
    signPeace(game, from, to, reason);
  } else {
    game.wars().refuse(from, to, game.ticks());
    tell(game, "refused", from, to, game.ticks() + PEACE_RETRY_TICKS, reason);
  }
  return true;
}

function signPeace(
  game: Game,
  from: Player,
  to: Player,
  reason?: PeaceReason,
): void {
  const until = game.ticks() + PEACE_TICKS;
  game.wars().sign(from, to, game.ticks(), until);
  for (const [a, b] of [
    [from, to],
    [to, from],
  ]) {
    armyField(game)?.cancelReinforcements(a, b.smallID());
    for (const missile of a.units(UnitType.CruiseMissile)) {
      const tile = missile.targetTile();
      if (tile !== undefined && game.owner(tile) === b) missile.delete(false);
    }
    if (a.hasEmbargoAgainst(b)) {
      if (a.type() === PlayerType.Nation) a.stopEmbargo(b);
      else a.endTemporaryEmbargo(b);
    }
    // What the war did to their relations is forgiven, no more.
    while (a.relation(b) < Relation.Neutral) a.updateRelation(b, 25);
  }
  tell(game, "signed", from, to, until, reason);
  let nukes = 0;
  for (const count of cancelNukesBetween(game, from, to).values()) {
    nukes += count;
  }
  if (nukes === 0) return;
  for (const [a, b] of [
    [from, to],
    [to, from],
  ]) {
    if (a.type() !== PlayerType.Human) continue;
    game.displayMessage(
      "events_display.peace_nukes_cancelled",
      MessageType.PEACE,
      a.id(),
      undefined,
      { name: b.displayName(), count: nukes },
      undefined,
      b.id(),
    );
  }
}

/** Once a tick: ends the wars, offers and peaces whose time has come. */
export function endDueAgreements(game: Game): void {
  const due = game.wars().sweep(game, PEACE_OFFER_TICKS);
  if (due === null) return;
  const player = (id: number): Player | null => {
    const p = game.playerBySmallID(id);
    return p.isPlayer() ? (p as Player) : null;
  };
  for (const war of due.wars) {
    const [a, b] = [player(war.a), player(war.b)];
    if (a !== null && b !== null) tell(game, "faded", a, b, 0);
  }
  for (const { from, to } of due.offers) {
    const [a, b] = [player(from), player(to)];
    if (a !== null && b !== null) tell(game, "expired", a, b, 0);
  }
  for (const { a: low, b: high } of due.peaces) {
    const [a, b] = [player(low), player(high)];
    if (a?.isAlive() && b?.isAlive()) tell(game, "over", a, b, 0);
  }
}

function tell(
  game: Game,
  event: PeaceUpdate["event"],
  from: Player,
  to: Player,
  until: Tick,
  reason?: PeaceReason,
): void {
  if (from.type() !== PlayerType.Human && to.type() !== PlayerType.Human) {
    return;
  }
  game.addUpdate({
    type: GameUpdateType.Peace,
    event,
    from: from.smallID(),
    to: to.smallID(),
    until,
    ...(reason === undefined ? {} : { reason }),
  });
}
