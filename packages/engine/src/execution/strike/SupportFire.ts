import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  BOMBER_SPEED,
  readyBombers,
  SALVO_NOTICE_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { zInt } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type { Game, Player } from "../../game/Game";
import { BombRunExecution } from "../air/BombRunExecution";
import { CoastalStrikeExecution } from "./CoastalStrikeExecution";

/** The attacks a landing or an airborne assault is chained to. */
export interface StrikeSupport {
  /** The submarines' salvo, just before the troops arrive. */
  salvo: boolean;
  /** The bombers, as they arrive. */
  bombers: boolean;
}

export const NO_SUPPORT: StrikeSupport = { salvo: false, bombers: false };

/** The support falls this long before the troops arrive (ticks). */
export const SUPPORT_LEAD_TICKS = 60;

/** When each supporting attack sets out; null once gone, or not asked for. */
export class SupportFire {
  constructor(
    private salvoAt: number | null = null,
    private bombersAt: number | null = null,
  ) {}

  /** Ticks the slowest support asked for needs before the troops arrive. */
  static leadTime(
    mg: Game,
    attacker: Player,
    dst: TileRef,
    support: StrikeSupport,
  ): number {
    return Math.max(
      support.salvo ? SALVO_NOTICE_TICKS + SUPPORT_LEAD_TICKS : 0,
      support.bombers ? bomberFlight(mg, attacker, dst) + BOMBS_LEAD_TICKS : 0,
    );
  }

  /** Times the support for troops that arrive at tick `arrival`. */
  static plan(
    mg: Game,
    attacker: Player,
    dst: TileRef,
    support: StrikeSupport,
    arrival: number,
  ): SupportFire {
    return new SupportFire(
      support.salvo ? arrival - SALVO_NOTICE_TICKS - SUPPORT_LEAD_TICKS : null,
      support.bombers
        ? arrival - bomberFlight(mg, attacker, dst) - BOMBS_LEAD_TICKS
        : null,
    );
  }

  /** To call as time passes: sends what is due. */
  tick(mg: Game, attacker: Player, dst: TileRef, ticks: number): void {
    if (this.salvoAt !== null && ticks >= this.salvoAt) {
      this.salvoAt = null;
      mg.addExecution(new CoastalStrikeExecution(attacker, dst));
    }
    if (this.bombersAt !== null && ticks >= this.bombersAt) {
      this.bombersAt = null;
      mg.addExecution(new BombRunExecution(attacker, dst));
    }
  }

  state(): SupportFireState {
    return { salvoAt: this.salvoAt, bombersAt: this.bombersAt };
  }

  static restore(s: SupportFireState): SupportFire {
    return new SupportFire(s.salvoAt, s.bombersAt);
  }
}

/** The bombs fall this long before the troops arrive (ticks). */
const BOMBS_LEAD_TICKS = 10;

/** Ticks the farthest bomber that can come needs to be there. */
function bomberFlight(mg: Game, attacker: Player, dst: TileRef): number {
  const wing = readyBombers(mg, attacker.units(UnitType.Bomber), dst, (b) =>
    b.targetUnit(),
  );
  const last = wing[wing.length - 1];
  if (last === undefined) return 0;
  const d2 = mg.euclideanDistSquared(last.tile(), dst);
  return Math.ceil(Math.sqrt(d2) / BOMBER_SPEED);
}

export const SupportFireSchema = z.object({
  salvoAt: zInt().nullable(),
  bombersAt: zInt().nullable(),
});
type SupportFireState = z.infer<typeof SupportFireSchema>;
