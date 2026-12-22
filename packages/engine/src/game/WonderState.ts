import type { Gold } from "@sovnation/engine-api/game/GameTypes";
import type { Game, Player } from "./Game";

const gifts = new WeakMap<Game, Map<number, Gold>>();

/**
 * Gold each player (small id) was given since the wonders were last paid.
 * A wonder pays on what a country earns, not on what it is handed, or two
 * friends could pass the same gold back and forth and make more of it.
 */
export function giftsSincePaid(mg: Game): Map<number, Gold> {
  let map = gifts.get(mg);
  if (map === undefined) {
    map = new Map();
    gifts.set(mg, map);
  }
  return map;
}

export function noteGift(mg: Game, to: Player, gold: Gold): void {
  const map = giftsSincePaid(mg);
  map.set(to.smallID(), (map.get(to.smallID()) ?? 0n) + gold);
}
