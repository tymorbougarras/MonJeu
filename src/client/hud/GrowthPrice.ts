/**
 * GrowthPrice — SovNation: what one more level of a building costs me now.
 * The engine sets the price of a kind of building, wherever it stands: it is
 * asked at most once a second, and the last answer holds in between. Read by
 * the golden arrow (GrowthArrowController) and by the corner card.
 */

import {
  type BuildableUnit,
  bulkCost,
  type Gold,
  type UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { PlayerView, UnitView } from "../view";
import { askGrowth } from "./BuildingGrowth";

/** An answer is good for that long, milliseconds. */
const FRESH = 1000;

interface Said {
  price: Gold | null;
  asked: number;
  waiting: boolean;
}

const prices = new WeakMap<PlayerView, Map<UnitType, Said>>();

/** Null as long as the engine has not said. */
export function growthPrice(
  me: PlayerView,
  building: UnitView,
  now = performance.now(),
): Gold | null {
  let mine = prices.get(me);
  if (mine === undefined) prices.set(me, (mine = new Map()));
  const type = building.type();
  let said = mine.get(type);
  if (said === undefined) {
    mine.set(type, (said = { price: null, asked: -Infinity, waiting: false }));
  }
  if (!said.waiting && now - said.asked >= FRESH) {
    ask(me, building, said, now);
  }
  return said.price;
}

function ask(me: PlayerView, building: UnitView, said: Said, now: number) {
  said.waiting = true;
  said.asked = now;
  askGrowth(me, building)
    .then((sale: BuildableUnit | null) => {
      if (sale !== null) said.price = bulkCost(sale, 1);
    })
    .catch((error) => console.warn("No price to enlarge a building:", error))
    .finally(() => (said.waiting = false));
}
