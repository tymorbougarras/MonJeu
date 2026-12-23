import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { MILITIA } from "@sovnation/engine-lib/game/Balance";
import {
  contactRatio,
  frontCells,
  groundSlowness,
  groundWeight,
  type HeldGround,
} from "@sovnation/engine-lib/game/Contact";
import type { ArmyField } from "./ArmyField";
import type { Game, Player } from "./Game";
import { type SeaFire, seaFireAt } from "./SeaFire";

/** A place counts the soldiers this many cells around it (24 tiles wide). */
export const WINDOW = 1;

/**
 * SovNation: a place of the front as the battle counts it (FrontBattle),
 * for whoever wants to know before sending anyone. Writes nothing.
 */

/** What the ground of a tile does to a battle, for `holder` (null: free).
 *  `ships`: those that weigh in the attack on it (seaFire). */
export function heldGround(
  mg: Game,
  tile: TileRef,
  holder: Player | null,
  ships: SeaFire | null = null,
): Required<HeldGround> {
  const config = mg.config();
  return {
    terrain: mg.terrainType(tile),
    post:
      holder !== null &&
      mg.hasUnitNearby(
        tile,
        config.defensePostRange(),
        UnitType.DefensePost,
        holder.id(),
      ),
    ground: config.groundAt(mg.map(), tile, mg.ticks()),
    fallout: falloutAt(mg, tile),
    traitor: holder?.isTraitor() === true ? config.traitorDefenseDebuff() : 1,
    ships: ships === null ? 1 : seaFireAt(mg, ships, tile) / 100,
  };
}

/** How many attackers each soldier of `holder` on `tile` is worth. */
export function placeWeight(
  mg: Game,
  tile: TileRef,
  holder: Player,
  ships: SeaFire | null = null,
): number {
  return groundWeight(heldGround(mg, tile, holder, ships));
}

/** How many times slower than a plain `tile` is taken. */
export function placeSlowness(mg: Game, tile: TileRef): number {
  return groundSlowness(
    mg.terrainType(tile),
    mg.config().groundAt(mg.map(), tile, mg.ticks()),
    falloutAt(mg, tile),
  );
}

function falloutAt(mg: Game, tile: TileRef): number {
  if (!mg.hasFallout(tile)) return 1;
  return mg
    .config()
    .falloutDefenseModifier(mg.numTilesWithFallout() / mg.numLandTiles());
}

/**
 * How many attackers it takes to be as strong as all that holds the place of
 * `tile`, on the land of `foe`: soldiers, inhabitants and ground.
 */
export function heldAt(
  mg: Game,
  field: ArmyField,
  foe: Player,
  tile: TileRef,
  ships: SeaFire | null = null,
): number {
  const c0 = field.cellOf(tile);
  let tiles = 0;
  const { land } = field.field(foe);
  field.forCellsAround(c0, WINDOW, (c) => {
    tiles += land.get(c) ?? 0;
  });
  const there = field.standingNear(foe, c0, WINDOW) + MILITIA * tiles;
  return placeWeight(mg, tile, foe, ships) * there;
}

/** Of `sent` soldiers of `p` along their front, how many a place counts. */
export function atOnePlace(p: Player, sent: number): number {
  const wide = 2 * WINDOW + 1;
  return sent * Math.min(1, wide / frontCells(p.numTilesOwned()));
}

/** Attackers of `p` for each defender of `foe` at `tile`, once `sent` are there. */
export function ratioAt(
  mg: Game,
  field: ArmyField,
  p: Player,
  foe: Player,
  tile: TileRef,
  sent: number,
  ships: SeaFire | null = null,
): number {
  const held = heldAt(mg, field, foe, tile, ships);
  return contactRatio(atOnePlace(p, sent), 1, held);
}
