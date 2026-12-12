import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { worldEventFlagAt } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import {
  zInt,
  zRandom,
  zRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Unit } from "../../game/Game";
import { worldEvents } from "../../game/WorldEventState";
import { execSnapshotType } from "../../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../../snapshot/SnapshotContext";
import {
  AIRPORT_FIGHTERS_PER_LEVEL,
  AIRPORT_MAX_FIGHTERS,
  CARGO_MIN_DIST,
  CARGO_SPAWN_ODDS,
  FIGHTER_RESPAWN_TICKS,
  MAX_CARGO_PLANES,
} from "./AirRules";
import { CargoPlaneExecution } from "./CargoPlaneExecution";
import { FighterJetExecution } from "./FighterJetExecution";

/** Fighters currently based on `base`. */
export function fightersOf(base: Unit): number {
  let n = 0;
  for (const jet of base.owner().units(UnitType.FighterJet)) {
    if (jet.isActive() && jet.targetUnit() === base) n++;
  }
  return n;
}

/**
 * Keeps `base` (an airport or a carrier) staffed with `wanted` fighters,
 * one launch per FIGHTER_RESPAWN_TICKS. Returns the tick of the last launch.
 */
export function staffFighters(
  mg: Game,
  base: Unit,
  wanted: number,
  lastLaunch: number,
): number {
  if (mg.ticks() - lastLaunch < FIGHTER_RESPAWN_TICKS) return lastLaunch;
  if (fightersOf(base) >= wanted) return lastLaunch;
  mg.addExecution(new FighterJetExecution(base.owner(), base));
  return mg.ticks();
}

/**
 * An airport: a port for planes. It keeps fighters patrolling its zone
 * (one per level, up to AIRPORT_MAX_FIGHTERS) and sends cargo planes to
 * the airports of players it can trade with.
 */
export class AirportExecution implements Execution {
  private active = true;
  private mg: Game;
  private random: PseudoRandom;
  private checkOffset = 0;
  private lastFighterLaunch = -FIGHTER_RESPAWN_TICKS;

  constructor(private airport: Unit) {}

  init(mg: Game, ticks: number): void {
    this.mg = mg;
    this.random = new PseudoRandom(ticks * 17 + this.airport.id());
    this.checkOffset = ticks % 10;
  }

  tick(ticks: number): void {
    if (!this.airport.isActive()) {
      this.active = false;
      return;
    }
    if (this.airport.isUnderConstruction()) return;
    if ((ticks + this.checkOffset) % 10 !== 0) return;

    this.lastFighterLaunch = staffFighters(
      this.mg,
      this.airport,
      Math.min(
        AIRPORT_MAX_FIGHTERS,
        AIRPORT_FIGHTERS_PER_LEVEL * this.airport.level(),
      ),
      this.lastFighterLaunch,
    );

    if (this.mg.unitCount(UnitType.CargoPlane) >= MAX_CARGO_PLANES) return;
    // Volcanic ash grounds cargo flights.
    if (
      worldEventFlagAt(
        this.mg,
        worldEvents(this.mg),
        this.airport.tile(),
        ticks,
        "groundsAir",
      )
    ) {
      return;
    }
    for (let i = 0; i < this.airport.level(); i++) {
      if (!this.random.chance(CARGO_SPAWN_ODDS)) continue;
      const dst = this.pickDestination();
      if (dst !== null) {
        this.mg.addExecution(
          new CargoPlaneExecution(this.airport.owner(), this.airport, dst),
        );
      }
      return;
    }
  }

  /** A trading partner's airport, weighted by level, far enough away. */
  private pickDestination(): Unit | null {
    const owner = this.airport.owner();
    const here = this.airport.tile();
    const options: Unit[] = [];
    let total = 0;
    for (const p of this.mg.players()) {
      if (p === owner || !owner.canTrade(p)) continue;
      for (const a of p.units(UnitType.Airport)) {
        if (!a.isActive() || a.isUnderConstruction()) continue;
        if (
          this.mg.euclideanDistSquared(here, a.tile()) <
          CARGO_MIN_DIST * CARGO_MIN_DIST
        ) {
          continue;
        }
        options.push(a);
        total += a.level();
      }
    }
    if (total === 0) return null;
    let roll = this.random.nextInt(0, total);
    for (const a of options) {
      if (roll < a.level()) return a;
      roll -= a.level();
    }
    return null;
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return AirportSnapshot.write({
      active: this.active,
      airport: w.unit(this.airport),
      init:
        this.mg === undefined
          ? null
          : {
              random: w.random(this.random),
              checkOffset: this.checkOffset,
              lastFighterLaunch: this.lastFighterLaunch,
            },
    });
  }

  restoreSnapshot(s: AirportState, r: SnapshotReader): void {
    this.active = s.active;
    this.airport = r.unit(s.airport);
    if (s.init !== null) {
      this.mg = r.game;
      this.random = r.random(s.init.random);
      this.checkOffset = s.init.checkOffset;
      this.lastFighterLaunch = s.init.lastFighterLaunch;
    }
  }
}

const AirportStateSchema = z.object({
  active: z.boolean(),
  airport: zRef(),
  init: z
    .object({
      random: zRandom(),
      checkOffset: zInt(),
      lastFighterLaunch: zInt(),
    })
    .nullable(),
});
type AirportState = z.infer<typeof AirportStateSchema>;

export const AirportSnapshot = execSnapshotType({
  name: "Airport",
  version: 1,
  schema: AirportStateSchema,
  cls: () => AirportExecution,
});
