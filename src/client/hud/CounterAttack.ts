import type { AttackUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { counterAttackTroops, SendAttackIntentEvent } from "../Transport";
import type { PlayerView } from "../view";
import { invasionTile } from "./FrontTile";
import type { OrderContext } from "./MapOrders";

/**
 * SovNation: answers an invasion where it comes in, with as many troops as it
 * has, or the share the slider says when that is less.
 */
export function repelAttack(
  { game, me, ui, eventBus }: OrderContext,
  attack: AttackUpdate,
): void {
  const attacker = game.playerBySmallID(attack.attackerID) as PlayerView;
  const troops = counterAttackTroops(
    attack.troops,
    ui.attackRatio * me.troops(),
  );
  void invasionTile(game, attack).then((front) =>
    eventBus.emit(new SendAttackIntentEvent(attacker.id(), troops, front)),
  );
}
