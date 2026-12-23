import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GATHER_WAY_TICKS,
  paceNear,
  SAILORS,
  seaPace,
} from "@sovnation/engine-lib/game/SeaPace";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Game, Unit } from "../../game/Game";
import { sameSide } from "./NavalCombat";

/** It looks around it this often (ticks). */
const LOOK_TICKS = 10;
/** An enemy ship this close costs it the last of its speed. */
export const ENEMY_CLOSE = 60;
/** Ships this close to each other, bound this close to one spot, sail
 *  together, as long as they are further than that from it. */
export const COMPANY_RANGE = 45;

/**
 * The pace of a ship on its way somewhere (engine-lib/game/SeaPace.ts): it
 * gathers way, sails faster alone than in company or near an enemy, and slows
 * down before its spot. A ship that fights or patrols does so at its fighting
 * pace, without this.
 */
export class Cruise {
  /** Half tiles per tick, now and at the most. */
  private pace: number;
  private top: number;
  private lookAt = 0;

  constructor(
    private readonly mg: Game,
    private readonly ship: Unit,
  ) {
    this.pace = this.top = seaPace(ship.type()).fight;
  }

  /** How many tiles it sails in this tick, `left` tiles from its spot. */
  tiles(left: number): number {
    const ticks = this.mg.ticks();
    if (ticks >= this.lookAt) {
      this.lookAt = ticks + LOOK_TICKS;
      this.top = this.topPace();
    }
    const wanted = paceNear(this.ship.type(), this.top, left);
    if (wanted < this.pace) this.pace = wanted;
    else if (wanted > this.pace && ticks % GATHER_WAY_TICKS === 0) this.pace++;
    return (((ticks + 1) * this.pace) >> 1) - ((ticks * this.pace) >> 1);
  }

  /** Whether it goes faster than when it fights. */
  hasWay(): boolean {
    return this.pace > seaPace(this.ship.type()).fight;
  }

  /** It stops, fights, or breaks ice: it has to gather way again. */
  slow(): void {
    this.pace = this.top = seaPace(this.ship.type()).fight;
    this.lookAt = 0;
  }

  private topPace(): number {
    const { mg, ship } = this;
    const owner = ship.owner();
    const own = seaPace(ship.type());
    const station = ship.warshipState().patrolTile;
    let pace = own.alone;
    for (const { unit, distSquared } of mg.nearbyUnits(
      ship.tile(),
      ENEMY_CLOSE,
      SAILORS,
    )) {
      if (unit === ship || !unit.isActive()) continue;
      const state = unit.warshipState();
      if (unit.owner() !== owner) {
        if (
          state.state !== "docked" &&
          (unit.type() !== UnitType.Submarine || unit.isTargetable()) &&
          !sameSide(unit.owner(), owner) &&
          owner.canAttackPlayer(unit.owner(), true)
        ) {
          return own.company;
        }
        continue;
      }
      if (
        distSquared <= COMPANY_RANGE * COMPANY_RANGE &&
        state.state === "patrolling" &&
        this.sailsAlong(unit.tile(), state.patrolTile, station)
      ) {
        pace = Math.min(pace, own.company, seaPace(unit.type()).company);
      }
    }
    return pace;
  }

  /** Whether a sister ship is on its way to the same place. */
  private sailsAlong(
    from: TileRef,
    to: TileRef | undefined,
    station: TileRef | undefined,
  ): boolean {
    if (to === undefined || station === undefined) return false;
    const near = COMPANY_RANGE * COMPANY_RANGE;
    return (
      this.mg.isValidRef(to) &&
      this.mg.isValidRef(station) &&
      this.mg.euclideanDistSquared(to, station) <= near &&
      this.mg.euclideanDistSquared(from, to) > near
    );
  }

  /** Null at its fighting pace: nothing to remember. */
  state(): CruiseState | null {
    if (this.lookAt === 0) return null;
    return { pace: this.pace, top: this.top, lookAt: this.lookAt };
  }

  restore(s: CruiseState | undefined): this {
    if (s === undefined) return this;
    this.pace = s.pace;
    this.top = s.top;
    this.lookAt = s.lookAt;
    return this;
  }
}

export const CruiseStateSchema = z.object({
  pace: zInt(),
  top: zInt(),
  lookAt: zInt(),
});
type CruiseState = z.infer<typeof CruiseStateSchema>;

/** What a ship's snapshot keeps of its pace: nothing when it is at rest. */
export function cruiseState(cruise: Cruise | undefined): {
  cruise?: CruiseState;
} {
  const state = cruise?.state() ?? null;
  return state === null ? {} : { cruise: state };
}
