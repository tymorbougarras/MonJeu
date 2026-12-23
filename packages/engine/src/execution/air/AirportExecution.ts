import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { CARGO_RARITY } from "@sovnation/engine-lib/game/Balance";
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
import { CargoPlaneExecution } from "./CargoPlaneExecution";

export interface WeightedAirport {
  airport: Unit;
  weight: number;
}

/**
 * An airport: a port for planes. It sends cargo planes exactly the way a
 * port sends trade ships (same pity timer and saturation but fewer, same
 * partners: every player it is not under embargo with, enemies included,
 * the nearest and friendly ones more often), except that planes fly
 * straight over land and sea, so any airport in the world is a partner.
 * It is also the base airlifts take off from. It has no fighters: those
 * fly from carriers only.
 */
export class AirportExecution implements Execution {
  private active = true;
  private mg: Game;
  private random: PseudoRandom;
  private checkOffset = 0;
  private rejections = 0;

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
    const since = (ticks + this.checkOffset) % 10;
    this.mg.rest(this, ticks + 10 - since);
    if (since !== 0) return;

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
    if (!this.shouldSendCargo()) return;
    const dst = this.pickDestination(this.tradingAirports());
    if (dst !== null) {
      this.mg.addExecution(
        new CargoPlaneExecution(this.airport.owner(), this.airport, dst),
      );
    }
  }

  /** PortExecution.shouldSpawnTradeShip, for planes: fewer of them. */
  private shouldSendCargo(): boolean {
    const inFlight = this.mg.unitCount(UnitType.CargoPlane);
    const levels = this.airport.owner().unitCount(UnitType.Airport);
    for (let i = 0; i < this.airport.level(); i++) {
      const rate =
        CARGO_RARITY *
        this.mg.config().tradeShipSpawnRate(this.rejections, inFlight, levels);
      if (this.random.chance(rate)) {
        this.rejections = 0;
        return true;
      }
      this.rejections++;
    }
    return false;
  }

  /**
   * PortExecution.tradingPorts, for planes: every airport of a player we
   * can trade with, weighted by level, x2 for the nearest few and x2 for
   * friends, unless closer than the short-range debuff.
   */
  tradingAirports(): WeightedAirport[] {
    const owner = this.airport.owner();
    const here = this.airport.tile();
    const config = this.mg.config();
    const airports = this.mg
      .players()
      .filter((p) => p !== owner && p.canTrade(owner))
      .flatMap((p) => p.units(UnitType.Airport))
      .filter((a) => a.isActive() && !a.isUnderConstruction())
      .sort(
        (a, b) =>
          this.mg.manhattanDist(here, a.tile()) -
            this.mg.manhattanDist(here, b.tile()) || a.id() - b.id(),
      );
    const closeCount = config.proximityBonusPortsNb(airports.length);
    return airports.map((other, i) => {
      let multiplier = 1;
      const tooClose =
        this.mg.manhattanDist(here, other.tile()) <
        config.tradeShipShortRangeDebuff();
      if (!tooClose && i < closeCount) multiplier++;
      if (!tooClose && owner.isFriendly(other.owner())) multiplier++;
      return { airport: other, weight: other.level() * multiplier };
    });
  }

  private pickDestination(options: WeightedAirport[]): Unit | null {
    let total = 0;
    for (const { weight } of options) total += weight;
    if (total === 0) return null;
    let roll = this.random.nextInt(0, total);
    for (const { airport, weight } of options) {
      if (roll < weight) return airport;
      roll -= weight;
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
              rejections: this.rejections,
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
      this.rejections = s.init.rejections ?? 0;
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
      /** Absent in snapshots from before airports traded like ports. */
      rejections: zInt().optional(),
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
